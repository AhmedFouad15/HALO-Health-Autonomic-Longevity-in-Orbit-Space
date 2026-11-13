const { db } = require('../database/db');
const {
  METRIC_THRESHOLDS,
  SUBJECTIVE_THRESHOLDS,
  SORENESS_THRESHOLDS,
} = require('../config/thresholds');
const { CONDITIONS } = require('../config/conditions');
const { getAstronautMetrics } = require('./healthEngine');

// ============================================================================
// HELPER: COLLECT ALL CLINICAL EVIDENCE FOR ONE ASTRONAUT
// ============================================================================

function collectAstronautContext(astronautId) {
  const metrics = getAstronautMetrics(astronautId);

  // Determine anchor timestamp (latest ring reading or current UTC time)
  const latestReadingRow = db
    .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
    .get(astronautId);

  const nowDate = latestReadingRow?.maxTs ? new Date(latestReadingRow.maxTs) : new Date();
  const cutoff24hIso = new Date(nowDate.getTime() - 24 * 3600 * 1000).toISOString();
  const todayStr = nowDate.toISOString().slice(0, 10);

  // Astronaut & Spacecraft Mission Day
  const astroRow = db
    .prepare(
      `SELECT a.id, a.name, a.spacecraft_id, s.name AS spacecraft_name, s.mission_start_date
       FROM astronauts a
       LEFT JOIN spacecraft s ON a.spacecraft_id = s.id
       WHERE a.id = ?`
    )
    .get(astronautId);

  let missionDay = 1;
  if (astroRow?.mission_start_date) {
    const startMs = new Date(`${astroRow.mission_start_date}T00:00:00Z`).getTime();
    if (!Number.isNaN(startMs)) {
      missionDay = Math.max(1, Math.floor((nowDate.getTime() - startMs) / 86400000) + 1);
    }
  }

  // Today's checklist + recent 3 days checklists (for multi-day fluid or exercise patterns)
  const todayChecklist = db
    .prepare(`SELECT * FROM daily_checklists WHERE astronaut_id = ? AND date = ? LIMIT 1`)
    .get(astronautId, todayStr);

  const recentChecklists = db
    .prepare(
      `SELECT * FROM daily_checklists WHERE astronaut_id = ? ORDER BY date DESC, id DESC LIMIT 3`
    )
    .all(astronautId);

  // Recent symptom_logs (last 24h)
  const recentSymptoms = db
    .prepare(
      `SELECT * FROM symptom_logs WHERE astronaut_id = ? AND timestamp >= ? ORDER BY timestamp DESC`
    )
    .all(astronautId, cutoff24hIso);

  // Recent eva_events (ended within last 24h)
  const recentEvas = db
    .prepare(
      `SELECT * FROM eva_events WHERE astronaut_id = ? AND end_time >= ? ORDER BY end_time DESC`
    )
    .all(astronautId, cutoff24hIso);

  // Latest actis_tests row
  const latestActis = db
    .prepare(
      `SELECT * FROM actis_tests WHERE astronaut_id = ? ORDER BY timestamp DESC, id DESC LIMIT 1`
    )
    .get(astronautId);

  const hasActisLast24h = Boolean(
    latestActis && latestActis.timestamp && latestActis.timestamp >= cutoff24hIso
  );

  // Latest manual soreness reports per body part
  const sorenessRows = db
    .prepare(
      `SELECT body_part_id, soreness_level, note, timestamp
       FROM body_part_reports
       WHERE astronaut_id = ?
       ORDER BY timestamp DESC, id DESC`
    )
    .all(astronautId);

  const latestSorenessByPart = {};
  for (const r of sorenessRows) {
    if (!latestSorenessByPart[r.body_part_id]) {
      latestSorenessByPart[r.body_part_id] = r;
    }
  }

  return {
    astronautId,
    astroRow,
    missionDay,
    nowDate,
    cutoff24hIso,
    metrics,
    todayChecklist,
    recentChecklists,
    recentSymptoms,
    recentEvas,
    latestActis,
    hasActisLast24h,
    latestSorenessByPart,
  };
}

// ============================================================================
// HELPER: EVALUATE INDIVIDUAL TIER 1 CONDITIONS AGAINST COLLECTED CONTEXT
// ============================================================================

function hasSymptom(ctx, keys) {
  return ctx.recentSymptoms.find((s) => keys.includes(s.symptom_key));
}

function evaluateSingleCondition(condition, ctx) {
  const { metrics, todayChecklist, recentChecklists, latestSorenessByPart } = ctx;
  const evidenceUsed = [];
  const evidenceMissing = [];

  const hrVal = metrics.resting_heart_rate?.value;
  const hrvVal = metrics.hrv?.value;
  const spo2Val = metrics.spo2?.value;
  const tempVal = metrics.body_temperature?.value;
  const sleepDur = metrics.sleep_duration?.value;
  const deepPct = metrics.deep_sleep_pct?.value;
  const remPct = metrics.rem_sleep_pct?.value;
  const sleepEff = metrics.sleep_efficiency?.value;
  const dailyRad = metrics.daily_radiation_dose_rate?.value;
  const cumRad = metrics.cumulative_radiation_dose?.value;
  const co2Val = metrics.cabin_co2?.value;

  // Fluid intake: check today's checklist first, or average of recent 3 days if available
  const latestFluid =
    todayChecklist?.fluid_intake_l ??
    recentChecklists.find((c) => typeof c.fluid_intake_l === 'number')?.fluid_intake_l ??
    null;

  // Exercise minutes: check today's checklist or recent 3-day average
  const recentExValues = recentChecklists
    .map((c) => c.exercise_minutes)
    .filter((v) => typeof v === 'number');
  const avgRecentExercise =
    recentExValues.length > 0
      ? recentExValues.reduce((a, b) => a + b, 0) / recentExValues.length
      : null;

  // --------------------------------------------------------------------------
  // 1. behavioral_circadian_strain
  // --------------------------------------------------------------------------
  if (condition.id === 'behavioral_circadian_strain') {
    const sleepLow =
      (typeof sleepDur === 'number' && sleepDur < METRIC_THRESHOLDS.sleep_duration.warningLow) ||
      (typeof sleepEff === 'number' && sleepEff < METRIC_THRESHOLDS.sleep_efficiency.warningLow);

    if (typeof sleepDur === 'number' && sleepDur < METRIC_THRESHOLDS.sleep_duration.warningLow) {
      evidenceUsed.push(`sleep_duration ${sleepDur} hrs (< ${METRIC_THRESHOLDS.sleep_duration.warningLow} hrs)`);
    } else {
      evidenceMissing.push('sleep_duration < warningLow');
    }

    const hrvLow = typeof hrvVal === 'number' && hrvVal < METRIC_THRESHOLDS.hrv.warningLow;
    const fatigueHigh =
      todayChecklist && todayChecklist.fatigue > SUBJECTIVE_THRESHOLDS.fatigue.warningHigh;
    const stressHigh =
      todayChecklist && todayChecklist.stress > SUBJECTIVE_THRESHOLDS.stress.warningHigh;
    const burnoutSymptom = hasSymptom(ctx, [
      'burned_out',
      'insomnia',
      'cognitive_fog',
      'irritability',
    ]);

    if (hrvLow) evidenceUsed.push(`hrv ${hrvVal} ms (< ${METRIC_THRESHOLDS.hrv.warningLow} ms)`);
    if (fatigueHigh) evidenceUsed.push(`fatigue ${todayChecklist.fatigue}/10 (> ${SUBJECTIVE_THRESHOLDS.fatigue.warningHigh})`);
    if (stressHigh) evidenceUsed.push(`stress ${todayChecklist.stress}/10 (> ${SUBJECTIVE_THRESHOLDS.stress.warningHigh})`);
    if (burnoutSymptom) {
      evidenceUsed.push(`symptom_log '${burnoutSymptom.symptom_key}' (${burnoutSymptom.severity}/10)`);
    } else {
      evidenceMissing.push('behavioral symptom_log (e.g. burned_out)');
    }

    if (typeof deepPct === 'number' && deepPct < METRIC_THRESHOLDS.deep_sleep_pct.warningLow) {
      evidenceUsed.push(`deep_sleep_pct ${deepPct}% (< ${METRIC_THRESHOLDS.deep_sleep_pct.warningLow}%)`);
    }
    if (typeof remPct === 'number' && remPct < METRIC_THRESHOLDS.rem_sleep_pct.warningLow) {
      evidenceUsed.push(`rem_sleep_pct ${remPct}% (< ${METRIC_THRESHOLDS.rem_sleep_pct.warningLow}%)`);
    }

    if (!sleepLow || (!hrvLow && !fatigueHigh && !burnoutSymptom)) {
      return null;
    }

    return {
      matched: true,
      stage: 'active_advisory',
      confidence: evidenceUsed.length >= 3 ? 'high' : 'medium',
      evidenceUsed,
      evidenceMissing,
    };
  }

  // --------------------------------------------------------------------------
  // 2. acute_radiation_spe
  // --------------------------------------------------------------------------
  if (condition.id === 'acute_radiation_spe') {
    if (
      typeof dailyRad !== 'number' ||
      dailyRad <= METRIC_THRESHOLDS.daily_radiation_dose_rate.criticalHigh
    ) {
      return null;
    }

    evidenceUsed.push(
      `daily_radiation_dose_rate ${dailyRad} mSv/day (> criticalHigh ${METRIC_THRESHOLDS.daily_radiation_dose_rate.criticalHigh} mSv/day)`
    );

    if (
      typeof cumRad === 'number' &&
      cumRad > METRIC_THRESHOLDS.cumulative_radiation_dose.warningHigh
    ) {
      evidenceUsed.push(`cumulative_radiation_dose ${cumRad} mSv`);
    } else {
      evidenceMissing.push('cumulative_radiation_dose > warningHigh');
    }

    const radSymptom = hasSymptom(ctx, ['nausea', 'headache', 'anorexia', 'acute_fatigue']);
    if (radSymptom) {
      evidenceUsed.push(`symptom_log '${radSymptom.symptom_key}' (${radSymptom.severity}/10)`);
    } else {
      evidenceMissing.push('prodromal radiation symptom_log');
    }

    return {
      matched: true,
      stage: 'storm_shelter_advisory',
      confidence: 'high',
      evidenceUsed,
      evidenceMissing,
    };
  }

  // --------------------------------------------------------------------------
  // 3. hypoxia
  // --------------------------------------------------------------------------
  if (condition.id === 'hypoxia') {
    if (typeof spo2Val !== 'number' || spo2Val >= METRIC_THRESHOLDS.spo2.warningLow) {
      return null;
    }

    evidenceUsed.push(`spo2 ${spo2Val}% (< warningLow ${METRIC_THRESHOLDS.spo2.warningLow}%)`);

    if (spo2Val < METRIC_THRESHOLDS.spo2.criticalLow) {
      evidenceUsed.push(`spo2 critical (< ${METRIC_THRESHOLDS.spo2.criticalLow}%)`);
    }

    if (typeof hrVal === 'number' && hrVal > METRIC_THRESHOLDS.resting_heart_rate.warningHigh) {
      evidenceUsed.push(
        `resting_heart_rate ${hrVal} bpm (> warningHigh ${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} bpm)`
      );
    } else {
      evidenceMissing.push('elevated resting_heart_rate');
    }

    const hypSymptom = hasSymptom(ctx, [
      'dizzy',
      'dizziness',
      'dyspnea',
      'shortness_of_breath',
      'chest_tightness',
      'cyanosis',
    ]);
    if (hypSymptom) {
      evidenceUsed.push(`symptom_log '${hypSymptom.symptom_key}' (${hypSymptom.severity}/10)`);
    } else {
      evidenceMissing.push('hypoxia symptom_log (dyspnea/dizzy)');
    }

    return {
      matched: true,
      stage: spo2Val < METRIC_THRESHOLDS.spo2.criticalLow ? 'critical_hypoxia' : 'mild_hypoxia',
      confidence: evidenceUsed.length >= 2 ? 'high' : 'medium',
      evidenceUsed,
      evidenceMissing,
    };
  }

  // --------------------------------------------------------------------------
  // 4. kidney_stone_or_trauma
  // --------------------------------------------------------------------------
  if (condition.id === 'kidney_stone_or_trauma') {
    const flankSymptom = hasSymptom(ctx, ['flank_pain', 'hematuria', 'costovertebral_pain']);
    const abPelvisSoreness =
      latestSorenessByPart.abdomen || latestSorenessByPart.pelvis;
    const hasSevereCorePain =
      abPelvisSoreness &&
      abPelvisSoreness.soreness_level >= SORENESS_THRESHOLDS.manual_soreness.redMin;
    const lowFluid = typeof latestFluid === 'number' && latestFluid < 1.5;

    if (!flankSymptom && !(hasSevereCorePain && lowFluid)) {
      return null;
    }

    if (flankSymptom) {
      evidenceUsed.push(`symptom_log '${flankSymptom.symptom_key}' (${flankSymptom.severity}/10)`);
    }
    if (hasSevereCorePain) {
      evidenceUsed.push(
        `${abPelvisSoreness.body_part_id} soreness ${abPelvisSoreness.soreness_level}/10`
      );
    }
    if (lowFluid) {
      evidenceUsed.push(`fluid_intake_l ${latestFluid} L (< 1.5 L)`);
    } else {
      evidenceMissing.push('fluid_intake_l < 1.5 L');
    }

    return {
      matched: true,
      stage: 'active_advisory',
      confidence: evidenceUsed.length >= 2 ? 'high' : 'medium',
      evidenceUsed,
      evidenceMissing,
    };
  }

  // --------------------------------------------------------------------------
  // 5. motion_sickness_or_dehydration
  // --------------------------------------------------------------------------
  if (condition.id === 'motion_sickness_or_dehydration') {
    const smsSymptom = hasSymptom(ctx, ['nausea', 'vertigo', 'vomiting', 'motion_sickness']);
    if (!smsSymptom) {
      return null;
    }

    evidenceUsed.push(`symptom_log '${smsSymptom.symptom_key}' (${smsSymptom.severity}/10)`);
    if (typeof latestFluid === 'number' && latestFluid < 1.5) {
      evidenceUsed.push(`fluid_intake_l ${latestFluid} L (< 1.5 L)`);
    } else {
      evidenceMissing.push('fluid_intake_l < 1.5 L');
    }

    return {
      matched: true,
      stage: 'active_advisory',
      confidence: evidenceUsed.length >= 2 ? 'high' : 'medium',
      evidenceUsed,
      evidenceMissing,
    };
  }

  // --------------------------------------------------------------------------
  // 6. viral_reactivation
  // --------------------------------------------------------------------------
  if (condition.id === 'viral_reactivation') {
    const tempHigh =
      typeof tempVal === 'number' && tempVal > METRIC_THRESHOLDS.body_temperature.warningHigh;
    const hrvLow = typeof hrvVal === 'number' && hrvVal < METRIC_THRESHOLDS.hrv.warningLow;
    const viralSymptom = hasSymptom(ctx, [
      'rash',
      'fever_chills',
      'swollen_lymph_nodes',
      'malaise',
    ]);

    if (!tempHigh || (!hrvLow && !viralSymptom)) {
      return null;
    }

    evidenceUsed.push(
      `body_temperature ${tempVal} °C (> ${METRIC_THRESHOLDS.body_temperature.warningHigh} °C)`
    );
    if (hrvLow) evidenceUsed.push(`hrv ${hrvVal} ms (< ${METRIC_THRESHOLDS.hrv.warningLow} ms)`);
    if (viralSymptom) {
      evidenceUsed.push(`symptom_log '${viralSymptom.symptom_key}' (${viralSymptom.severity}/10)`);
    } else {
      evidenceMissing.push('viral symptom_log (rash/malaise)');
    }

    return {
      matched: true,
      stage: 'active_advisory',
      confidence: evidenceUsed.length >= 2 ? 'high' : 'medium',
      evidenceUsed,
      evidenceMissing,
    };
  }

  // --------------------------------------------------------------------------
  // 7. deconditioning
  // --------------------------------------------------------------------------
  if (condition.id === 'deconditioning') {
    const lowExercise =
      avgRecentExercise !== null &&
      recentExValues.length > 0 &&
      avgRecentExercise < 45;

    if (!lowExercise) {
      return null;
    }

    evidenceUsed.push(
      `3-day average exercise_minutes is ${Math.round(avgRecentExercise)} min/day (< 45 min/day target)`
    );

    if (typeof hrVal === 'number' && hrVal > METRIC_THRESHOLDS.resting_heart_rate.warningHigh) {
      evidenceUsed.push(`resting_heart_rate ${hrVal} bpm`);
    } else {
      evidenceMissing.push('resting_heart_rate > warningHigh');
    }

    if (typeof deepPct === 'number' && deepPct < METRIC_THRESHOLDS.deep_sleep_pct.warningLow) {
      evidenceUsed.push(`deep_sleep_pct ${deepPct}%`);
    } else {
      evidenceMissing.push('deep_sleep_pct < warningLow');
    }

    return {
      matched: true,
      stage: 'countermeasure_deficit',
      confidence: evidenceUsed.length >= 2 ? 'high' : 'medium',
      evidenceUsed,
      evidenceMissing,
    };
  }

  // --------------------------------------------------------------------------
  // 8. decompression_sickness
  // --------------------------------------------------------------------------
  if (condition.id === 'decompression_sickness') {
    if (!ctx.recentEvas || ctx.recentEvas.length === 0) {
      return null;
    }

    const latestEva = ctx.recentEvas[0];
    const dcsSymptom = hasSymptom(ctx, [
      'joint_pain',
      'joint_bends_pain',
      'skin_mottling',
      'paresthesia',
      'chest_chokes',
    ]);
    const jointSoreness =
      latestSorenessByPart.left_shoulder ||
      latestSorenessByPart.right_shoulder ||
      latestSorenessByPart.left_knee ||
      latestSorenessByPart.right_knee;
    const hasJointSoreness =
      jointSoreness &&
      jointSoreness.soreness_level >= SORENESS_THRESHOLDS.manual_soreness.yellowMin;

    if (!dcsSymptom && !hasJointSoreness) {
      return null;
    }

    evidenceUsed.push(`recent EVA ended at ${latestEva.end_time} (within last 24h)`);
    const namedJoints = [];
    if (dcsSymptom) {
      evidenceUsed.push(`symptom_log '${dcsSymptom.symptom_key}' (${dcsSymptom.severity}/10)`);
      if (dcsSymptom.body_part_id && condition.affectedBodyParts.includes(dcsSymptom.body_part_id)) {
        namedJoints.push(dcsSymptom.body_part_id);
      }
    }
    if (hasJointSoreness) {
      evidenceUsed.push(
        `joint soreness on ${jointSoreness.body_part_id} (${jointSoreness.soreness_level}/10)`
      );
      if (!namedJoints.includes(jointSoreness.body_part_id)) {
        namedJoints.push(jointSoreness.body_part_id);
      }
    }
    if (typeof spo2Val === 'number' && spo2Val < METRIC_THRESHOLDS.spo2.warningLow) {
      evidenceUsed.push(`spo2 ${spo2Val}%`);
    } else {
      evidenceMissing.push('spo2 < warningLow');
    }

    return {
      matched: true,
      stage: 'post_eva_dcs_alert',
      confidence: 'high',
      evidenceUsed,
      evidenceMissing,
      primaryBodyPartsOverride: namedJoints.length > 0 ? namedJoints : condition.primaryBodyParts,
    };
  }

  // --------------------------------------------------------------------------
  // 9. cabin_co2_hypercapnia
  // --------------------------------------------------------------------------
  if (condition.id === 'cabin_co2_hypercapnia') {
    if (typeof co2Val !== 'number' || co2Val <= METRIC_THRESHOLDS.cabin_co2.warningHigh) {
      return null;
    }

    evidenceUsed.push(
      `cabin_co2 ${co2Val} mmHg (> warningHigh ${METRIC_THRESHOLDS.cabin_co2.warningHigh} mmHg)`
    );

    const co2Symptom = hasSymptom(ctx, ['headache', 'lethargy', 'mental_slowness', 'flushing']);
    if (co2Symptom) {
      evidenceUsed.push(`symptom_log '${co2Symptom.symptom_key}' (${co2Symptom.severity}/10)`);
    } else {
      evidenceMissing.push('hypercapnia symptom_log (headache/lethargy)');
    }

    return {
      matched: true,
      stage:
        co2Val > METRIC_THRESHOLDS.cabin_co2.criticalHigh
          ? 'critical_cabin_co2'
          : 'elevated_cabin_co2',
      confidence: co2Symptom ? 'high' : 'medium',
      evidenceUsed,
      evidenceMissing,
    };
  }

  // --------------------------------------------------------------------------
  // 10. venous_thromboembolism (Two-Stage ACTIS Pathway — NEVER confirmed)
  // --------------------------------------------------------------------------
  if (condition.id === 'venous_thromboembolism') {
    const dDimerCutoff = METRIC_THRESHOLDS.d_dimer.warningHigh; // 500 ng/mL
    const latestDdimer = ctx.latestActis?.d_dimer_ng_ml;

    // Rule: If an ACTIS D-dimer test exists and is normal (< warningHigh 500 ng/mL),
    // it lowers VTE to NO MATCH.
    if (typeof latestDdimer === 'number' && latestDdimer < dDimerCutoff) {
      return null;
    }

    const stage1Met =
      typeof hrVal === 'number' &&
      hrVal > METRIC_THRESHOLDS.resting_heart_rate.warningHigh &&
      typeof latestFluid === 'number' &&
      latestFluid < 1.5;

    const stage2Met = typeof latestDdimer === 'number' && latestDdimer >= dDimerCutoff;

    if (!stage1Met && !stage2Met) {
      return null;
    }

    if (stage1Met) {
      evidenceUsed.push(
        `resting_heart_rate ${hrVal} bpm (> ${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} bpm)`
      );
      evidenceUsed.push(`fluid_intake_l ${latestFluid} L (< 1.5 L)`);
    }

    // Always list "ultrasound confirmation" in evidenceMissing — VTE is never confirmed without ultrasound
    evidenceMissing.push('ultrasound confirmation');

    if (stage2Met) {
      evidenceUsed.push(
        `ACTIS d_dimer ${latestDdimer} ng/mL (>= warningHigh ${dDimerCutoff} ng/mL)`
      );
      return {
        matched: true,
        stage: 'possible_needs_ultrasound',
        confidence: stage1Met ? 'high' : 'medium',
        evidenceUsed,
        evidenceMissing,
      };
    }

    // Stage 1 is met and no ACTIS result exists in the last 24h
    if (stage1Met && !ctx.hasActisLast24h) {
      evidenceMissing.push('ACTIS D-dimer blood test (last 24h)');
      return {
        matched: true,
        stage: 'test_recommended',
        confidence: 'medium',
        evidenceUsed,
        evidenceMissing,
      };
    }

    return null;
  }

  return null;
}

// ============================================================================
// 1. matchConditions(astronautId)
// ============================================================================

function matchConditions(astronautId) {
  try {
    const ctx = collectAstronautContext(astronautId);
    const matches = [];

    for (const condition of CONDITIONS) {
      // Only evaluate Tier 1 conditions (Tier 2 requires hardware we do not have)
      if (condition.tier !== 1) continue;

      const evalOutcome = evaluateSingleCondition(condition, ctx);
      if (!evalOutcome || !evalOutcome.matched) continue;

      matches.push({
        conditionId: condition.id,
        name: condition.name,
        severity: condition.severity,
        stage: evalOutcome.stage,
        confidence: evalOutcome.confidence,
        evidenceLevel: condition.evidenceLevel,
        evidenceUsed: evalOutcome.evidenceUsed,
        evidenceMissing: evalOutcome.evidenceMissing,
        primaryBodyParts:
          evalOutcome.primaryBodyPartsOverride || condition.primaryBodyParts || [],
        affectedBodyParts: condition.affectedBodyParts,
        guidanceSteps: condition.guidanceSteps,
        flightSurgeonReference: condition.flightSurgeonReference,
        sourceUrl: condition.sourceUrl,
        verify: condition.verify,
      });
    }

    return matches;
  } catch {
    // Never crash on missing or malformed data
    return [];
  }
}

// ============================================================================
// 2. runSymptomCheck(astronautId, symptomKey, severity, bodyPartId)
// ============================================================================

function getLatestAnchorIso(astronautId) {
  const latestReadingRow = db
    .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
    .get(astronautId);
  const nowMs = Date.now();
  const maxRingMs = latestReadingRow?.maxTs ? new Date(latestReadingRow.maxTs).getTime() : 0;
  return new Date(Math.max(nowMs, maxRingMs + 1000)).toISOString();
}

function runSymptomCheck(astronautId, symptomKey, severity = 5, bodyPartId = null) {
  const nowIso = getLatestAnchorIso(astronautId);
  const clampedSeverity = Math.max(1, Math.min(10, Math.round(Number(severity) || 5)));

  db.prepare(
    `INSERT INTO symptom_logs (astronaut_id, timestamp, symptom_key, severity, body_part_id)
     VALUES (?, ?, ?, ?, ?)`
  ).run(astronautId, nowIso, symptomKey, clampedSeverity, bodyPartId);

  const matches = matchConditions(astronautId);
  const matchedNames =
    matches.length > 0 ? matches.map((m) => `${m.conditionId} (${m.stage})`).join(', ') : 'none';

  db.prepare(
    `INSERT INTO report_log (astronaut_id, timestamp, type, message)
     VALUES (?, ?, 'note', ?)`
  ).run(
    astronautId,
    nowIso,
    `Symptom logged: ${symptomKey} (severity ${clampedSeverity}/10${bodyPartId ? `, body_part: ${bodyPartId}` : ''}). Matched conditions: ${matchedNames}.`
  );

  return matches;
}

// ============================================================================
// 3. logActisTest(astronautId, dDimerValue)
// ============================================================================

function logActisTest(astronautId, dDimerValue) {
  const nowIso = getLatestAnchorIso(astronautId);
  const numericVal = Number(dDimerValue);

  db.prepare(
    `INSERT INTO actis_tests (astronaut_id, timestamp, d_dimer_ng_ml)
     VALUES (?, ?, ?)`
  ).run(astronautId, nowIso, numericVal);

  const matches = matchConditions(astronautId);
  const vteMatch = matches.find((m) => m.conditionId === 'venous_thromboembolism');

  const logType = vteMatch ? 'problem_active' : 'note';
  const statusMsg = vteMatch
    ? `ACTIS D-dimer logged: ${numericVal} ng/mL -> ${vteMatch.stage} (ultrasound confirmation required).`
    : `ACTIS D-dimer logged: ${numericVal} ng/mL (Normal < ${METRIC_THRESHOLDS.d_dimer.warningHigh} ng/mL; VTE ruled out).`;

  db.prepare(
    `INSERT INTO report_log (astronaut_id, timestamp, type, message)
     VALUES (?, ?, ?, ?)`
  ).run(astronautId, nowIso, logType, statusMsg);

  return matches;
}

module.exports = {
  matchConditions,
  runSymptomCheck,
  logActisTest,
};
