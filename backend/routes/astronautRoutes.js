const express = require('express');
const { db } = require('../database/db');
const { BODY_PART_MAP } = require('../config/thresholds');
const {
  getAstronautMetrics,
  getBodyPartStatus,
  computeHealthScore,
  syncAlerts,
} = require('../services/healthEngine');
const {
  runSymptomCheck,
  logActisTest,
} = require('../services/diagnosisEngine');

const router = express.Router();
const VALID_BODY_PARTS = Object.keys(BODY_PART_MAP);

// ============================================================================
// HELPER FUNCTIONS FOR ASTRONAUT ROUTES
// ============================================================================

function getAstronautOrNull(astronautId) {
  const id = Number(astronautId);
  if (!Number.isInteger(id) || id <= 0) return null;
  return db
    .prepare(
      `SELECT a.id, a.name, a.ring_id, a.spacecraft_id,
              s.name AS spacecraft_name, s.mission_start_date
       FROM astronauts a
       LEFT JOIN spacecraft s ON a.spacecraft_id = s.id
       WHERE a.id = ?`
    )
    .get(id);
}

function getLatestAnchorDateStr(astronautId) {
  const row = db
    .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
    .get(astronautId);
  return row?.maxTs ? row.maxTs.slice(0, 10) : new Date().toISOString().slice(0, 10);
}

function getLatestAnchorIso(astronautId) {
  const row = db
    .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
    .get(astronautId);
  const nowMs = Date.now();
  const maxRingMs = row?.maxTs ? new Date(row.maxTs).getTime() : 0;
  return new Date(Math.max(nowMs, maxRingMs + 1000)).toISOString();
}

function reevaluateAstronaut(astronautId) {
  const alertSummary = syncAlerts(astronautId);
  const scoreObj = computeHealthScore(astronautId);
  const nowIso = getLatestAnchorIso(astronautId);

  db.prepare(
    `INSERT INTO health_scores (astronaut_id, timestamp, score) VALUES (?, ?, ?)`
  ).run(astronautId, nowIso, scoreObj.score);

  return { alertSummary, scoreObj };
}

function buildAstronautStatusPayload(astro) {
  const now = new Date();
  const currentUtcDate = now.toISOString();
  const startMs = new Date(`${astro.mission_start_date}T00:00:00Z`).getTime();
  const elapsedMs = Math.max(0, now.getTime() - startMs);
  const missionDay = Math.floor(elapsedMs / 86400000) + 1;
  const elapsedHours = Math.floor((elapsedMs % 86400000) / 3600000);
  const elapsedMinutes = Math.floor((elapsedMs % 3600000) / 60000);
  const elapsedFormatted = `${missionDay - 1}d ${String(elapsedHours).padStart(2, '0')}h ${String(elapsedMinutes).padStart(2, '0')}m`;

  const rawMetrics = getAstronautMetrics(astro.id);
  const vitals = {};
  for (const [key, m] of Object.entries(rawMetrics)) {
    vitals[key] = {
      value: m.value,
      unit: m.unit,
      color: m.status,
      reason: m.reason,
    };
  }

  const scoreObj = computeHealthScore(astro.id);
  const todayStr = getLatestAnchorDateStr(astro.id);
  const todayChecklist = db
    .prepare(`SELECT * FROM daily_checklists WHERE astronaut_id = ? AND date = ? LIMIT 1`)
    .get(astro.id, todayStr);

  const activeAlertCount = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM alerts WHERE astronaut_id = ? AND state = 'active'`
    )
    .get(astro.id).cnt;

  const latestRingRow = db
    .prepare(
      `SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ? AND source = 'ring'`
    )
    .get(astro.id);

  return {
    astronaut: {
      id: astro.id,
      name: astro.name,
      ringId: astro.ring_id,
      spacecraftId: astro.spacecraft_id,
      spacecraftName: astro.spacecraft_name,
    },
    mission: {
      missionStartDate: astro.mission_start_date,
      missionDay,
      elapsedTime: elapsedFormatted,
      currentUtcDate,
      latestRingTimestamp: latestRingRow?.maxTs || currentUtcDate,
    },
    vitals,
    healthScore: {
      score: scoreObj.score,
      uncappedScore: scoreObj.uncappedScore,
      confidence: scoreObj.confidence,
      diagnosisPenalty: scoreObj.diagnosisPenalty,
      capApplied: scoreObj.capApplied,
      components: scoreObj.components,
    },
    checklistDoneToday: Boolean(todayChecklist),
    todayChecklist: todayChecklist || null,
    activeAlertsCount: activeAlertCount,
  };
}

function buildBodyPartsArray(astronautId) {
  const bodyMap = getBodyPartStatus(astronautId);
  return Object.values(bodyMap).map((part) => ({
    id: part.id,
    label: part.label,
    status: part.status,
    reasons: part.reasons,
    primaryAdvice: part.primaryAdvice,
    conditions: (part.conditions || []).map((c) => ({
      conditionId: c.conditionId,
      name: c.name,
      severity: c.severity,
      stage: c.stage,
      confidence: c.confidence,
      evidenceLevel: c.evidenceLevel,
      evidenceUsed: c.evidenceUsed,
      evidenceMissing: c.evidenceMissing,
      guidanceSteps: c.guidanceSteps,
      flightSurgeonReference: c.flightSurgeonReference,
      sourceUrl: c.sourceUrl,
      verify: c.verify,
    })),
  }));
}

// ============================================================================
// 1. GET /api/astronaut/:id/status
// ============================================================================

router.get('/:id/status', (req, res) => {
  try {
    const astro = getAstronautOrNull(req.params.id);
    if (!astro) {
      return res.status(404).json({ ok: false, error: `Astronaut with id '${req.params.id}' not found.` });
    }
    const data = buildAstronautStatusPayload(astro);
    return res.json({ ok: true, data });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 2. GET /api/astronaut/:id/body-parts
// ============================================================================

router.get('/:id/body-parts', (req, res) => {
  try {
    const astro = getAstronautOrNull(req.params.id);
    if (!astro) {
      return res.status(404).json({ ok: false, error: `Astronaut with id '${req.params.id}' not found.` });
    }
    const bodyParts = buildBodyPartsArray(astro.id);
    return res.json({ ok: true, data: { astronautId: astro.id, bodyParts } });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 3. GET /api/astronaut/:id/reports?limit=50
// ============================================================================

router.get('/:id/reports', (req, res) => {
  try {
    const astro = getAstronautOrNull(req.params.id);
    if (!astro) {
      return res.status(404).json({ ok: false, error: `Astronaut with id '${req.params.id}' not found.` });
    }

    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : 50;
    if (!Number.isInteger(rawLimit) || rawLimit < 1 || rawLimit > 500) {
      return res.status(400).json({ ok: false, error: 'Query parameter limit must be an integer between 1 and 500.' });
    }

    const reports = db
      .prepare(
        `SELECT id, astronaut_id, timestamp, type, message
         FROM report_log
         WHERE astronaut_id = ?
         ORDER BY timestamp DESC, id DESC
         LIMIT ?`
      )
      .all(astro.id, rawLimit);

    return res.json({ ok: true, data: { astronautId: astro.id, count: reports.length, reports } });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 4. GET /api/astronaut/:id/mirror
// ============================================================================

router.get('/:id/mirror', (req, res) => {
  try {
    const astro = getAstronautOrNull(req.params.id);
    if (!astro) {
      return res.status(404).json({ ok: false, error: `Astronaut with id '${req.params.id}' not found.` });
    }

    const status = buildAstronautStatusPayload(astro);
    const bodyParts = buildBodyPartsArray(astro.id);
    const latestReports = db
      .prepare(
        `SELECT id, astronaut_id, timestamp, type, message
         FROM report_log
         WHERE astronaut_id = ?
         ORDER BY timestamp DESC, id DESC
         LIMIT 20`
      )
      .all(astro.id);

    const recentChecklists = db
      .prepare(
        `SELECT date, mood, fatigue, stress, exercise_minutes, fluid_intake_l
         FROM daily_checklists
         WHERE astronaut_id = ?
         ORDER BY date DESC
         LIMIT 7`
      )
      .all(astro.id);

    return res.json({
      ok: true,
      data: {
        status,
        bodyParts,
        reports: latestReports,
        checklistProgress: {
          completedToday: status.checklistDoneToday,
          todayEntry: status.todayChecklist,
          last7DaysCount: recentChecklists.length,
          recentEntries: recentChecklists,
        },
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 5. POST /api/astronaut/:id/checklist
// ============================================================================

router.post('/:id/checklist', (req, res) => {
  try {
    const astro = getAstronautOrNull(req.params.id);
    if (!astro) {
      return res.status(404).json({ ok: false, error: `Astronaut with id '${req.params.id}' not found.` });
    }

    const { mood, fatigue, stress, exercise_minutes = null, fluid_intake_l = null } = req.body || {};

    for (const [field, val] of Object.entries({ mood, fatigue, stress })) {
      const num = Number(val);
      if (!Number.isInteger(num) || num < 1 || num > 10) {
        return res.status(400).json({
          ok: false,
          error: `Field '${field}' is required and must be an integer between 1 and 10.`,
        });
      }
    }

    const exMin =
      exercise_minutes !== null && exercise_minutes !== undefined ? Number(exercise_minutes) : null;
    if (exMin !== null && (Number.isNaN(exMin) || exMin < 0 || exMin > 600)) {
      return res.status(400).json({
        ok: false,
        error: `Field 'exercise_minutes' must be a number between 0 and 600.`,
      });
    }

    const fluidL =
      fluid_intake_l !== null && fluid_intake_l !== undefined ? Number(fluid_intake_l) : null;
    if (fluidL !== null && (Number.isNaN(fluidL) || fluidL < 0 || fluidL > 15)) {
      return res.status(400).json({
        ok: false,
        error: `Field 'fluid_intake_l' must be a number between 0 and 15.`,
      });
    }

    const todayStr = getLatestAnchorDateStr(astro.id);
    const nowIso = getLatestAnchorIso(astro.id);

    db.prepare(
      `INSERT INTO daily_checklists (astronaut_id, date, mood, fatigue, stress, exercise_minutes, fluid_intake_l)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(astronaut_id, date) DO UPDATE SET
         mood = excluded.mood,
         fatigue = excluded.fatigue,
         stress = excluded.stress,
         exercise_minutes = excluded.exercise_minutes,
         fluid_intake_l = excluded.fluid_intake_l`
    ).run(astro.id, todayStr, Number(mood), Number(fatigue), Number(stress), exMin, fluidL);

    db.prepare(
      `INSERT INTO report_log (astronaut_id, timestamp, type, message)
       VALUES (?, ?, 'checklist_complete', ?)`
    ).run(
      astro.id,
      nowIso,
      `${astro.name} completed daily check-in (Mood: ${mood}/10, Fatigue: ${fatigue}/10, Stress: ${stress}/10${
        exMin !== null ? `, Exercise: ${exMin}m` : ''
      }${fluidL !== null ? `, Fluid: ${fluidL}L` : ''}).`
    );

    const { scoreObj } = reevaluateAstronaut(astro.id);
    const savedRow = db
      .prepare(`SELECT * FROM daily_checklists WHERE astronaut_id = ? AND date = ?`)
      .get(astro.id, todayStr);

    return res.json({
      ok: true,
      data: {
        loggedInToday: true,
        checklist: savedRow,
        healthScore: scoreObj,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 6. POST /api/astronaut/:id/body-part-report
// ============================================================================

router.post('/:id/body-part-report', (req, res) => {
  try {
    const astro = getAstronautOrNull(req.params.id);
    if (!astro) {
      return res.status(404).json({ ok: false, error: `Astronaut with id '${req.params.id}' not found.` });
    }

    const { body_part_id, soreness_level, note = '' } = req.body || {};

    if (!body_part_id || !VALID_BODY_PARTS.includes(body_part_id)) {
      return res.status(400).json({
        ok: false,
        error: `Invalid body_part_id '${body_part_id}'. Valid body parts: ${VALID_BODY_PARTS.join(', ')}`,
      });
    }

    const sorenessNum = Number(soreness_level);
    if (soreness_level === undefined || soreness_level === null || Number.isNaN(sorenessNum) || sorenessNum < 0 || sorenessNum > 10) {
      return res.status(400).json({
        ok: false,
        error: `Field 'soreness_level' is required and must be a number between 0 and 10.`,
      });
    }

    const nowIso = getLatestAnchorIso(astro.id);

    db.prepare(
      `INSERT INTO body_part_reports (astronaut_id, body_part_id, soreness_level, note, timestamp)
       VALUES (?, ?, ?, ?, ?)`
    ).run(astro.id, body_part_id, sorenessNum, String(note || ''), nowIso);

    db.prepare(
      `INSERT INTO report_log (astronaut_id, timestamp, type, message)
       VALUES (?, ?, 'note', ?)`
    ).run(
      astro.id,
      nowIso,
      `Manual soreness logged on ${body_part_id} (${sorenessNum}/10)${note ? `: ${note}` : ''}.`
    );

    const { scoreObj } = reevaluateAstronaut(astro.id);
    const bodyMap = getBodyPartStatus(astro.id);
    const updatedPart = bodyMap[body_part_id];

    return res.json({
      ok: true,
      data: {
        astronautId: astro.id,
        bodyPart: {
          id: updatedPart.id,
          label: updatedPart.label,
          status: updatedPart.status,
          reasons: updatedPart.reasons,
          advice: updatedPart.advice,
          primaryAdvice: updatedPart.primaryAdvice,
          conditions: updatedPart.conditions,
        },
        healthScore: scoreObj,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 7. POST /api/astronaut/:id/symptoms
// ============================================================================

router.post('/:id/symptoms', (req, res) => {
  try {
    const astro = getAstronautOrNull(req.params.id);
    if (!astro) {
      return res.status(404).json({ ok: false, error: `Astronaut with id '${req.params.id}' not found.` });
    }

    const { symptom_key, severity = 5, body_part_id = null } = req.body || {};

    if (!symptom_key || typeof symptom_key !== 'string' || !symptom_key.trim()) {
      return res.status(400).json({
        ok: false,
        error: `Field 'symptom_key' is required and must be a non-empty string.`,
      });
    }

    const sevNum = Number(severity);
    if (!Number.isInteger(sevNum) || sevNum < 1 || sevNum > 10) {
      return res.status(400).json({
        ok: false,
        error: `Field 'severity' must be an integer between 1 and 10.`,
      });
    }

    if (body_part_id !== null && body_part_id !== undefined && !VALID_BODY_PARTS.includes(body_part_id)) {
      return res.status(400).json({
        ok: false,
        error: `Invalid body_part_id '${body_part_id}'. Valid body parts: ${VALID_BODY_PARTS.join(', ')}`,
      });
    }

    const matchedConditions = runSymptomCheck(
      astro.id,
      symptom_key.trim(),
      sevNum,
      body_part_id || null
    );

    const { scoreObj } = reevaluateAstronaut(astro.id);

    return res.json({
      ok: true,
      data: {
        astronautId: astro.id,
        symptomLogged: { symptom_key: symptom_key.trim(), severity: sevNum, body_part_id: body_part_id || null },
        matchedConditions,
        healthScore: scoreObj,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 8. POST /api/astronaut/:id/actis
// ============================================================================

router.post('/:id/actis', (req, res) => {
  try {
    const astro = getAstronautOrNull(req.params.id);
    if (!astro) {
      return res.status(404).json({ ok: false, error: `Astronaut with id '${req.params.id}' not found.` });
    }

    const { d_dimer_ng_ml } = req.body || {};
    const dDimerNum = Number(d_dimer_ng_ml);

    if (d_dimer_ng_ml === undefined || d_dimer_ng_ml === null || Number.isNaN(dDimerNum) || dDimerNum < 0) {
      return res.status(400).json({
        ok: false,
        error: `Field 'd_dimer_ng_ml' is required and must be a non-negative number.`,
      });
    }

    const matchedConditions = logActisTest(astro.id, dDimerNum);
    const { scoreObj } = reevaluateAstronaut(astro.id);
    const bodyMap = getBodyPartStatus(astro.id);

    return res.json({
      ok: true,
      data: {
        astronautId: astro.id,
        d_dimer_ng_ml: dDimerNum,
        matchedConditions,
        legsStatus: bodyMap.legs,
        healthScore: scoreObj,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 9. POST /api/astronaut/:id/eva
// ============================================================================

router.post('/:id/eva', (req, res) => {
  try {
    const astro = getAstronautOrNull(req.params.id);
    if (!astro) {
      return res.status(404).json({ ok: false, error: `Astronaut with id '${req.params.id}' not found.` });
    }

    const { start_time, end_time } = req.body || {};
    const startMs = Date.parse(start_time);
    const endMs = Date.parse(end_time);

    if (!start_time || !end_time || Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
      return res.status(400).json({
        ok: false,
        error: `Fields 'start_time' and 'end_time' must be valid ISO timestamps with end_time >= start_time.`,
      });
    }

    const startIso = new Date(startMs).toISOString();
    const endIso = new Date(endMs).toISOString();

    db.prepare(
      `INSERT INTO eva_events (astronaut_id, start_time, end_time) VALUES (?, ?, ?)`
    ).run(astro.id, startIso, endIso);

    db.prepare(
      `INSERT INTO report_log (astronaut_id, timestamp, type, message) VALUES (?, ?, 'note', ?)`
    ).run(astro.id, endIso, `${astro.name} logged EVA event (${startIso} to ${endIso}).`);

    const { scoreObj } = reevaluateAstronaut(astro.id);

    return res.json({
      ok: true,
      data: {
        astronautId: astro.id,
        eva: { start_time: startIso, end_time: endIso },
        healthScore: scoreObj,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
