const fs = require('node:fs');
const path = require('node:path');
const { db } = require('../database/db');
const {
  METRIC_THRESHOLDS,
  SUBJECTIVE_THRESHOLDS,
  SORENESS_THRESHOLDS,
  BODY_PART_MAP,
  evaluateMetric,
} = require('../config/thresholds');

// ============================================================================
// OPTIONAL COUNTERMEASURES LOADER (Falls back to placeholder if not delivered yet)
// ============================================================================

function loadCountermeasures() {
  const cmPath = path.join(__dirname, '..', 'config', 'countermeasures.js');
  if (fs.existsSync(cmPath)) {
    try {
      return require(cmPath);
    } catch {
      return {};
    }
  }
  return {};
}

function getAdviceForBodyPart(bodyPartId, status, spaceflightRisk) {
  const countermeasures = loadCountermeasures();
  const entry = countermeasures[bodyPartId];

  if (entry) {
    if (typeof entry === 'string') return entry;
    if (entry[status]) return entry[status];
    if (entry.default) return entry.default;
  }

  if (status === 'green') {
    return `[PLACEHOLDER - awaiting config/countermeasures.js] Status nominal for ${bodyPartId}. Continue daily Blueprint protocol.`;
  }
  return `[PLACEHOLDER - awaiting config/countermeasures.js] ${status.toUpperCase()} advisory for ${bodyPartId}: Follow NASA HRP countermeasure protocol for ${spaceflightRisk}`;
}

// ============================================================================
// HELPER UTILITIES: STATUS COMPARISON, REASONS & SCORE INTERPOLATION
// ============================================================================

const STATUS_SEVERITY = { green: 0, yellow: 1, red: 2 };

function worseStatus(statusA, statusB) {
  return STATUS_SEVERITY[statusB] > STATUS_SEVERITY[statusA] ? statusB : statusA;
}

function round(val, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

/**
 * Builds a plain-language reason when a metric is 'yellow' or 'red' using only
 * the cutoff definitions in thresholds.js.
 */
function buildMetricReason(metricName, value, status, rule) {
  if (status === 'green' || value === null || value === undefined) return null;

  const formattedVal = `${round(value, 2)} ${rule.unit}`;
  const severityWord = status === 'red' ? 'Critical' : 'Warning';

  if (metricName === 'manual_soreness') {
    const cutoff = status === 'red' ? rule.redMin : rule.yellowMin;
    return `${severityWord}: manual soreness is ${formattedVal} (threshold >= ${cutoff}).`;
  }

  if (rule.criticalLow !== undefined && value < rule.criticalLow) {
    return `${severityWord}: ${metricName} is too low at ${formattedVal} (critical below ${rule.criticalLow} ${rule.unit}). ${rule.explanation}`;
  }
  if (rule.warningLow !== undefined && value < rule.warningLow) {
    return `${severityWord}: ${metricName} is low at ${formattedVal} (normal starts at ${rule.warningLow} ${rule.unit}). ${rule.explanation}`;
  }
  if (rule.criticalHigh !== undefined && value > rule.criticalHigh) {
    return `${severityWord}: ${metricName} is too high at ${formattedVal} (critical above ${rule.criticalHigh} ${rule.unit}). ${rule.explanation}`;
  }
  if (rule.warningHigh !== undefined && value > rule.warningHigh) {
    return `${severityWord}: ${metricName} is elevated at ${formattedVal} (normal up to ${rule.warningHigh} ${rule.unit}). ${rule.explanation}`;
  }

  return `${severityWord}: ${metricName} is ${formattedVal} (${status}).`;
}

/**
 * Converts a single metric reading + status into a 0-100 sub-score.
 * Anchors: green = 100, yellow = ~60 (interpolated 45-75), red = ~20 (interpolated 10-25).
 */
function scoreSingleMetric(metricName, value) {
  const allRules = { ...METRIC_THRESHOLDS, ...SUBJECTIVE_THRESHOLDS };
  const rule = allRules[metricName];
  if (!rule || typeof value !== 'number' || Number.isNaN(value)) {
    return null;
  }

  const status = evaluateMetric(metricName, value);

  if (status === 'green') {
    return 100;
  }

  if (status === 'yellow') {
    if (
      rule.warningLow !== undefined &&
      rule.criticalLow !== undefined &&
      value < rule.warningLow &&
      rule.warningLow > rule.criticalLow
    ) {
      const ratio = (value - rule.criticalLow) / (rule.warningLow - rule.criticalLow);
      return round(45 + Math.max(0, Math.min(1, ratio)) * 30, 1);
    }
    if (
      rule.warningHigh !== undefined &&
      rule.criticalHigh !== undefined &&
      value > rule.warningHigh &&
      rule.criticalHigh > rule.warningHigh
    ) {
      const ratio = (rule.criticalHigh - value) / (rule.criticalHigh - rule.warningHigh);
      return round(45 + Math.max(0, Math.min(1, ratio)) * 30, 1);
    }
    return 60;
  }

  // status === 'red'
  if (rule.criticalLow !== undefined && value < rule.criticalLow && rule.criticalLow > 0) {
    const ratio = Math.max(0, value / rule.criticalLow);
    return round(10 + ratio * 15, 1);
  }
  if (rule.criticalHigh !== undefined && value > rule.criticalHigh && rule.criticalHigh > 0) {
    const excessRatio = Math.min(1, (value - rule.criticalHigh) / rule.criticalHigh);
    return round(25 - excessRatio * 15, 1);
  }
  return 20;
}

// ============================================================================
// 1. getAstronautMetrics(astronautId)
// ============================================================================

function getAstronautMetrics(astronautId) {
  const metricsResult = {};

  // Find the latest ring timestamp for this astronaut so "last 24 hours" is anchored to their latest telemetry
  const latestReadingRow = db
    .prepare(
      `SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ? AND source = 'ring'`
    )
    .get(astronautId);

  const maxRingTs = latestReadingRow?.maxTs ? new Date(latestReadingRow.maxTs) : new Date();
  const cutoff24hIso = new Date(maxRingTs.getTime() - 24 * 3600 * 1000).toISOString();

  // A. 24-hour average for ring metrics
  const ringMetrics = ['resting_heart_rate', 'hrv', 'spo2', 'body_temperature'];
  const avgStmt = db.prepare(`
    SELECT AVG(value) AS avgVal, COUNT(*) AS cnt
    FROM ring_readings
    WHERE astronaut_id = ? AND metric = ? AND timestamp >= ?
  `);

  for (const mName of ringMetrics) {
    const rule = METRIC_THRESHOLDS[mName];
    const row = avgStmt.get(astronautId, mName, cutoff24hIso);
    if (!row || row.cnt === 0 || row.avgVal === null) {
      metricsResult[mName] = {
        value: null,
        unit: rule.unit,
        status: 'missing',
        reason: `No ${mName} readings found in the last 24 hours.`,
      };
    } else {
      const val = round(row.avgVal, 2);
      const status = evaluateMetric(mName, val);
      metricsResult[mName] = {
        value: val,
        unit: rule.unit,
        status,
        reason: buildMetricReason(mName, val, status, rule),
      };
    }
  }

  // B. Latest night sleep session
  const latestSleep = db
    .prepare(
      `SELECT * FROM sleep_sessions WHERE astronaut_id = ? ORDER BY date DESC, id DESC LIMIT 1`
    )
    .get(astronautId);

  const sleepMap = {
    sleep_duration: latestSleep?.duration_hours,
    deep_sleep_pct: latestSleep?.deep_sleep_pct,
    rem_sleep_pct: latestSleep?.rem_sleep_pct,
    sleep_efficiency: latestSleep?.sleep_efficiency,
  };

  for (const [mName, rawVal] of Object.entries(sleepMap)) {
    const rule = METRIC_THRESHOLDS[mName];
    if (rawVal === undefined || rawVal === null) {
      metricsResult[mName] = {
        value: null,
        unit: rule.unit,
        status: 'missing',
        reason: `No sleep session recorded for ${mName}.`,
      };
    } else {
      const val = round(rawVal, 2);
      const status = evaluateMetric(mName, val);
      metricsResult[mName] = {
        value: val,
        unit: rule.unit,
        status,
        reason: buildMetricReason(mName, val, status, rule),
      };
    }
  }

  // C. Latest radiation & cabin_co2 readings from ring_readings
  const latestSensorMetrics = [
    'daily_radiation_dose_rate',
    'cumulative_radiation_dose',
    'cabin_co2',
  ];
  const latestSensorStmt = db.prepare(`
    SELECT value FROM ring_readings
    WHERE astronaut_id = ? AND metric = ?
    ORDER BY timestamp DESC, id DESC LIMIT 1
  `);

  for (const mName of latestSensorMetrics) {
    const rule = METRIC_THRESHOLDS[mName];
    if (!rule) continue;
    const row = latestSensorStmt.get(astronautId, mName);
    if (!row || row.value === null || row.value === undefined) {
      metricsResult[mName] = {
        value: null,
        unit: rule.unit,
        status: 'missing',
        reason: `No ${mName} reading available.`,
      };
    } else {
      const val = round(row.value, 2);
      const status = evaluateMetric(mName, val);
      metricsResult[mName] = {
        value: val,
        unit: rule.unit,
        status,
        reason: buildMetricReason(mName, val, status, rule),
      };
    }
  }

  // D. Latest ACTIS D-dimer blood test from actis_tests
  if (METRIC_THRESHOLDS.d_dimer) {
    const dRule = METRIC_THRESHOLDS.d_dimer;
    const actisRow = db
      .prepare(
        `SELECT d_dimer_ng_ml, timestamp FROM actis_tests WHERE astronaut_id = ? ORDER BY timestamp DESC, id DESC LIMIT 1`
      )
      .get(astronautId);

    if (!actisRow || actisRow.d_dimer_ng_ml === null || actisRow.d_dimer_ng_ml === undefined) {
      metricsResult.d_dimer = {
        value: null,
        unit: dRule.unit,
        status: 'missing',
        reason: 'No ACTIS D-dimer test recorded.',
      };
    } else {
      const val = round(actisRow.d_dimer_ng_ml, 2);
      const status = evaluateMetric('d_dimer', val);
      metricsResult.d_dimer = {
        value: val,
        unit: dRule.unit,
        status,
        reason: buildMetricReason('d_dimer', val, status, dRule),
      };
    }
  }

  return metricsResult;
}

// ============================================================================
// 2. getBodyPartStatus(astronautId)
// ============================================================================

function getBodyPartStatus(astronautId) {
  const metrics = getAstronautMetrics(astronautId);

  // Check today's daily_checklists for subjective mood/fatigue/stress
  // Anchor "today" to the astronaut's latest reading date so UTC midnight rollovers never miss today's checklist
  const latestReadingRow = db
    .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
    .get(astronautId);
  const todayStr = latestReadingRow?.maxTs
    ? latestReadingRow.maxTs.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const todayChecklist = db
    .prepare(`SELECT * FROM daily_checklists WHERE astronaut_id = ? AND date = ? LIMIT 1`)
    .get(astronautId, todayStr);

  // Query latest manual soreness report for a given body part
  const latestSorenessStmt = db.prepare(`
    SELECT soreness_level, note, timestamp
    FROM body_part_reports
    WHERE astronaut_id = ? AND body_part_id = ?
    ORDER BY timestamp DESC, id DESC LIMIT 1
  `);

  const results = {};

  // Body parts whose automated sensor metrics are secondary only (yellow at most from automated metrics;
  // red only from manual soreness >= 7 or a matched red condition), plus secondary metric links
  // (sleep_duration is primary on 'brain' and secondary on 'head' and 'eyes').
  const SECONDARY_METRIC_ONLY_PARTS = new Set(['neck', 'spine', 'lower_back', 'pelvis']);
  const isSecondaryAutoMetricForPart = (partId, metricName) =>
    SECONDARY_METRIC_ONLY_PARTS.has(partId) ||
    (metricName === 'sleep_duration' && (partId === 'head' || partId === 'eyes'));

  for (const [partId, partDef] of Object.entries(BODY_PART_MAP)) {
    let worst = 'green';
    const reasons = [];
    const triggeredBy = [];

    // 1. Evaluate automated metrics linked to this body part
    for (const metricName of partDef.affectedByMetrics) {
      if (metricName === 'manual_soreness') continue;

      const mInfo = metrics[metricName];
      if (!mInfo || mInfo.status === 'missing') continue;

      if (mInfo.status === 'yellow' || mInfo.status === 'red') {
        const effectiveAutoStatus =
          isSecondaryAutoMetricForPart(partId, metricName) && mInfo.status === 'red'
            ? 'yellow'
            : mInfo.status;
        worst = worseStatus(worst, effectiveAutoStatus);
        triggeredBy.push({
          metric: metricName,
          value: mInfo.value,
          unit: mInfo.unit,
          status: effectiveAutoStatus,
        });
        if (mInfo.reason) reasons.push(mInfo.reason);
      }
    }

    // 2. If this is the brain, also evaluate today's subjective mood, fatigue, and stress
    if (partId === 'brain' && todayChecklist) {
      for (const subjKey of ['mood', 'fatigue', 'stress']) {
        const val = todayChecklist[subjKey];
        if (typeof val === 'number') {
          const subjStatus = evaluateMetric(subjKey, val);
          if (subjStatus === 'yellow' || subjStatus === 'red') {
            worst = worseStatus(worst, subjStatus);
            const subjRule = SUBJECTIVE_THRESHOLDS[subjKey];
            const subjReason = buildMetricReason(subjKey, val, subjStatus, subjRule);
            triggeredBy.push({
              metric: subjKey,
              value: val,
              unit: subjRule.unit,
              status: subjStatus,
            });
            if (subjReason) reasons.push(subjReason);
          }
        }
      }
    }

    // 3. Evaluate latest manual soreness report for this body part
    const sorenessRow = latestSorenessStmt.get(astronautId, partId);
    if (sorenessRow && typeof sorenessRow.soreness_level === 'number') {
      const sVal = sorenessRow.soreness_level;
      const sStatus = evaluateMetric('manual_soreness', sVal);
      if (sStatus === 'yellow' || sStatus === 'red') {
        worst = worseStatus(worst, sStatus);
        const sRule = SORENESS_THRESHOLDS.manual_soreness;
        const baseReason = buildMetricReason('manual_soreness', sVal, sStatus, sRule);
        const noteText = sorenessRow.note ? ` Note: "${sorenessRow.note}"` : '';
        triggeredBy.push({
          metric: 'manual_soreness',
          value: sVal,
          unit: sRule.unit,
          status: sStatus,
        });
        reasons.push(`${baseReason}${noteText}`);
      }
    }

    const defaultAdvice = getAdviceForBodyPart(partId, worst, partDef.spaceflightRisk);
    results[partId] = {
      id: partDef.id,
      label: partDef.label,
      status: worst,
      reasons,
      advice: defaultAdvice,
      primaryAdvice: defaultAdvice,
      conditions: [],
      triggeredBy,
    };
  }

  // 4. Integrate Diagnosis Engine matched conditions:
  //    - A matched condition sets its primaryBodyParts to its effective severity,
  //      and its other affectedBodyParts to 'yellow' at most.
  //    - If confidence is 'medium' or 'low', or stage === 'test_recommended',
  //      reduce the severity one level (red -> yellow, yellow -> yellow).
  //    - The worst status wins. Add the condition's name to that part's reasons.
  //    - Order matched conditions per body part by severity (red before yellow), then by confidence.
  const diagPath = path.join(__dirname, 'diagnosisEngine.js');
  if (fs.existsSync(diagPath)) {
    const { matchConditions } = require('./diagnosisEngine');
    const matchedConditions = matchConditions(astronautId);

    const CONFIDENCE_RANK = { high: 3, medium: 2, low: 1 };
    const SEVERITY_RANK = { red: 2, yellow: 1, green: 0 };

    const conditionsByBodyPart = {};
    for (const match of matchedConditions) {
      // Determine effective severity for primaryBodyParts:
      // If confidence is 'medium' or 'low', or stage is 'test_recommended', reduce one level (red -> yellow, yellow -> yellow)
      let effectivePrimarySeverity = match.severity || 'yellow';
      if (
        match.confidence === 'medium' ||
        match.confidence === 'low' ||
        match.stage === 'test_recommended'
      ) {
        effectivePrimarySeverity = 'yellow';
      }

      const primaryList = Array.isArray(match.primaryBodyParts)
        ? match.primaryBodyParts
        : [];

      // Secondary body parts light up ONLY when the match is red severity
      // or high confidence at a non-advisory stage.
      const isAdvisoryStage =
        match.stage === 'active_advisory' ||
        match.stage === 'countermeasure_deficit' ||
        match.stage === 'elevated_cabin_co2' ||
        match.stage === 'test_recommended';
      const shouldLightSecondary =
        match.severity === 'red' || (match.confidence === 'high' && !isAdvisoryStage);

      for (const bp of match.affectedBodyParts || []) {
        if (!results[bp]) continue;
        const isPrimary = primaryList.includes(bp);
        if (!isPrimary && !shouldLightSecondary) continue;

        if (!conditionsByBodyPart[bp]) conditionsByBodyPart[bp] = [];
        conditionsByBodyPart[bp].push(match);

        const partConditionStatus = isPrimary ? effectivePrimarySeverity : 'yellow';

        results[bp].status = worseStatus(results[bp].status, partConditionStatus);
        results[bp].triggeredBy.push({
          metric: `condition:${match.conditionId}`,
          value: match.stage,
          unit: 'diagnosis',
          status: partConditionStatus,
        });

        const condReason = `Matched condition: ${match.name} (${match.stage}, ${partConditionStatus.toUpperCase()})`;
        if (!results[bp].reasons.includes(condReason)) {
          results[bp].reasons.push(condReason);
        }
      }
    }

    // Sort conditions per body part: severity (red before yellow), then confidence (high before medium before low)
    for (const [bp, condList] of Object.entries(conditionsByBodyPart)) {
      condList.sort((a, b) => {
        const sevDiff = (SEVERITY_RANK[b.severity] || 0) - (SEVERITY_RANK[a.severity] || 0);
        if (sevDiff !== 0) return sevDiff;
        return (CONFIDENCE_RANK[b.confidence] || 0) - (CONFIDENCE_RANK[a.confidence] || 0);
      });

      const topCondition = condList[0];
      const topGuidanceText = (topCondition.guidanceSteps || []).join(' ');

      results[bp].conditions = condList;
      results[bp].primaryAdvice = topGuidanceText || results[bp].primaryAdvice;
      results[bp].advice = results[bp].primaryAdvice;
      results[bp].guidanceSteps = topCondition.guidanceSteps || [];
    }
  }

  return results;
}

// ============================================================================
// 3. computeHealthScore(astronautId)
// ============================================================================

function computeHealthScore(astronautId) {
  const metrics = getAstronautMetrics(astronautId);
  const bodyStatuses = getBodyPartStatus(astronautId);
  const latestReadingRow = db
    .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
    .get(astronautId);
  const todayStr = latestReadingRow?.maxTs
    ? latestReadingRow.maxTs.slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  const todayChecklist = db
    .prepare(`SELECT * FROM daily_checklists WHERE astronaut_id = ? AND date = ? LIMIT 1`)
    .get(astronautId, todayStr);

  const componentDefs = [
    {
      key: 'sleep',
      weight: 0.3,
      metrics: ['sleep_duration', 'deep_sleep_pct', 'rem_sleep_pct', 'sleep_efficiency'],
      sourceObj: metrics,
    },
    {
      key: 'cardiovascular',
      weight: 0.25,
      metrics: ['resting_heart_rate', 'spo2'],
      sourceObj: metrics,
    },
    {
      key: 'recovery',
      weight: 0.15,
      metrics: ['hrv'],
      sourceObj: metrics,
    },
    {
      key: 'radiation',
      weight: 0.15,
      metrics: ['daily_radiation_dose_rate', 'cumulative_radiation_dose'],
      sourceObj: metrics,
    },
    {
      key: 'subjective',
      weight: 0.15,
      metrics: ['mood', 'fatigue', 'stress'],
      sourceObj: todayChecklist
        ? {
            mood: { value: todayChecklist.mood },
            fatigue: { value: todayChecklist.fatigue },
            stress: { value: todayChecklist.stress },
          }
        : {},
    },
  ];

  const components = {};
  let totalExpectedSignals = 0;
  let availableSignals = 0;
  let activeWeightSum = 0;
  let weightedPointsSum = 0;
  const missingNotes = [];

  for (const comp of componentDefs) {
    const subScores = [];
    for (const mName of comp.metrics) {
      totalExpectedSignals++;
      const rawVal = comp.sourceObj[mName]?.value;
      if (typeof rawVal === 'number' && !Number.isNaN(rawVal)) {
        const s = scoreSingleMetric(mName, rawVal);
        if (s !== null) {
          subScores.push(s);
          availableSignals++;
        }
      } else {
        missingNotes.push(`Missing ${mName}`);
      }
    }

    if (subScores.length > 0) {
      const avgSubScore = round(
        subScores.reduce((acc, v) => acc + v, 0) / subScores.length,
        1
      );
      const weightedContribution = round(avgSubScore * comp.weight, 2);
      activeWeightSum += comp.weight;
      weightedPointsSum += weightedContribution;

      components[comp.key] = {
        weight: comp.weight,
        rawScore: avgSubScore,
        weightedContribution,
        availableMetrics: subScores.length,
        totalMetrics: comp.metrics.length,
      };
    } else {
      components[comp.key] = {
        weight: comp.weight,
        rawScore: null,
        weightedContribution: 0,
        availableMetrics: 0,
        totalMetrics: comp.metrics.length,
        note: `No data available for ${comp.key} component`,
      };
    }
  }

  const baseWeightedScore =
    activeWeightSum > 0 ? round(weightedPointsSum / activeWeightSum, 1) : 0;

  // Subtract diagnosis penalty: 4 per matched yellow condition, 8 per matched red condition, up to 15 max,
  // applied BEFORE the red-part cap.
  let diagnosisPenalty = 0;
  const diagPath = path.join(__dirname, 'diagnosisEngine.js');
  if (fs.existsSync(diagPath)) {
    const { matchConditions } = require('./diagnosisEngine');
    const matchedConditions = matchConditions(astronautId);
    let rawPenalty = 0;
    for (const match of matchedConditions) {
      rawPenalty += match.severity === 'red' ? 8 : 4;
    }
    diagnosisPenalty = Math.min(15, rawPenalty);
  }

  const uncappedScore = round(Math.max(0, baseWeightedScore - diagnosisPenalty), 1);

  // Apply Red Body-Part Score Cap ONLY when the cap actually lowers the score (uncappedScore > cap):
  // - If 3 or more body parts are 'red', score cannot exceed 65.
  // - If 1 or 2 body parts are 'red', score cannot exceed 75.
  const redBodyParts = Object.values(bodyStatuses)
    .filter((p) => p.status === 'red')
    .map((p) => p.id);

  let finalScore = uncappedScore;
  let capApplied = null;

  if (redBodyParts.length >= 3 && uncappedScore > 65) {
    finalScore = 65;
    capApplied = `Capped at 65 (${redBodyParts.length} red body parts: ${redBodyParts.join(', ')}; uncapped was ${uncappedScore})`;
  } else if (redBodyParts.length >= 1 && redBodyParts.length < 3 && uncappedScore > 75) {
    finalScore = 75;
    capApplied = `Capped at 75 (${redBodyParts.length} red body part(s): ${redBodyParts.join(', ')}; uncapped was ${uncappedScore})`;
  }

  const confidence = round(availableSignals / totalExpectedSignals, 2);

  return {
    astronautId,
    score: finalScore,
    uncappedScore,
    diagnosisPenalty,
    capApplied,
    confidence,
    missingNotes,
    components,
  };
}

// ============================================================================
// 4. syncAlerts(astronautId)
// ============================================================================

function syncAlerts(astronautId) {
  const bodyStatuses = getBodyPartStatus(astronautId);
  const nowIso = new Date().toISOString();

  const activeAlerts = db
    .prepare(`SELECT * FROM alerts WHERE astronaut_id = ? AND state = 'active'`)
    .all(astronautId);

  const activeByBodyPart = {};
  for (const alert of activeAlerts) {
    activeByBodyPart[alert.body_part_id] = alert;
  }

  const insertAlertStmt = db.prepare(`
    INSERT INTO alerts (astronaut_id, body_part_id, status, metric, reason, state, created_at, resolved_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?, NULL)
  `);

  const updateAlertStmt = db.prepare(`
    UPDATE alerts
    SET status = ?, metric = ?, reason = ?
    WHERE id = ?
  `);

  const resolveAlertStmt = db.prepare(`
    UPDATE alerts
    SET state = 'resolved', resolved_at = ?
    WHERE id = ?
  `);

  const insertLogStmt = db.prepare(`
    INSERT INTO report_log (astronaut_id, timestamp, type, message)
    VALUES (?, ?, ?, ?)
  `);

  const summary = { opened: 0, updated: 0, resolved: 0, unchanged: 0 };

  const syncTx = db.transaction(() => {
    for (const [partId, partInfo] of Object.entries(bodyStatuses)) {
      const existing = activeByBodyPart[partId];
      const currentStatus = partInfo.status;
      const primaryMetric =
        partInfo.triggeredBy.length > 0
          ? partInfo.triggeredBy.map((t) => t.metric).join(', ')
          : 'diagnosis_engine';
      const combinedReason =
        partInfo.reasons.length > 0
          ? partInfo.reasons.join(' | ')
          : `${partInfo.label} returned to optimal bounds.`;

      if (currentStatus === 'yellow' || currentStatus === 'red') {
        if (!existing) {
          insertAlertStmt.run(
            astronautId,
            partId,
            currentStatus,
            primaryMetric,
            combinedReason,
            nowIso
          );
          insertLogStmt.run(
            astronautId,
            nowIso,
            'problem_active',
            `[${currentStatus.toUpperCase()}] ${partInfo.label} (${partId}): ${combinedReason}`
          );
          summary.opened++;
        } else if (existing.status !== currentStatus) {
          updateAlertStmt.run(currentStatus, primaryMetric, combinedReason, existing.id);
          insertLogStmt.run(
            astronautId,
            nowIso,
            'problem_active',
            `[STATUS CHANGE ${existing.status.toUpperCase()} -> ${currentStatus.toUpperCase()}] ${partInfo.label} (${partId}): ${combinedReason}`
          );
          summary.updated++;
        } else {
          summary.unchanged++;
        }
      } else if (currentStatus === 'green' && existing) {
        resolveAlertStmt.run(nowIso, existing.id);
        insertLogStmt.run(
          astronautId,
          nowIso,
          'problem_resolved',
          `[RESOLVED] ${partInfo.label} (${partId}) is back to GREEN.`
        );
        summary.resolved++;
      }
    }
  });

  syncTx();
  return summary;
}

// ============================================================================
// 5. evaluateAll()
// ============================================================================

function evaluateAll() {
  const astronauts = db.prepare(`SELECT id, name FROM astronauts ORDER BY id ASC`).all();
  const insertScoreStmt = db.prepare(`
    INSERT INTO health_scores (astronaut_id, timestamp, score)
    VALUES (?, ?, ?)
  `);
  const nowIso = new Date().toISOString();

  const results = [];

  const evalTx = db.transaction(() => {
    for (const astro of astronauts) {
      const alertSummary = syncAlerts(astro.id);
      const scoreResult = computeHealthScore(astro.id);
      insertScoreStmt.run(astro.id, nowIso, scoreResult.score);

      results.push({
        astronautId: astro.id,
        name: astro.name,
        score: scoreResult.score,
        uncappedScore: scoreResult.uncappedScore,
        diagnosisPenalty: scoreResult.diagnosisPenalty,
        capApplied: scoreResult.capApplied,
        confidence: scoreResult.confidence,
        components: scoreResult.components,
        alertSummary,
      });
    }
  });

  evalTx();
  return results;
}

module.exports = {
  getAstronautMetrics,
  getBodyPartStatus,
  computeHealthScore,
  syncAlerts,
  evaluateAll,
};
