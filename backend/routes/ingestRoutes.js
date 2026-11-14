const express = require('express');
const { db } = require('../database/db');
const { METRIC_THRESHOLDS } = require('../config/thresholds');
const { computeHealthScore, syncAlerts } = require('../services/healthEngine');

const router = express.Router();
const VALID_METRICS = Object.keys(METRIC_THRESHOLDS);
const VALID_SOURCES = ['ring', 'spacecraft_sensor', 'habitat_sensor', 'simulation'];

function resolveDbSource(requestedSource, metricName) {
  if (requestedSource !== 'simulation') {
    return requestedSource;
  }
  if (
    metricName === 'daily_radiation_dose_rate' ||
    metricName === 'cumulative_radiation_dose'
  ) {
    return 'spacecraft_sensor';
  }
  if (metricName === 'cabin_co2') {
    return 'habitat_sensor';
  }
  return 'ring';
}

// ============================================================================
// POST /api/ingest
// Body: { astronaut_id, source, readings: [{ timestamp, metric, value }] }
// ============================================================================

router.post('/', (req, res) => {
  try {
    const { astronaut_id, source = 'ring', readings } = req.body || {};

    const astroId = Number(astronaut_id);
    if (!Number.isInteger(astroId) || astroId <= 0) {
      return res.status(400).json({
        ok: false,
        error: `Field 'astronaut_id' is required and must be a positive integer.`,
      });
    }

    const astro = db.prepare(`SELECT id, name FROM astronauts WHERE id = ?`).get(astroId);
    if (!astro) {
      return res.status(404).json({
        ok: false,
        error: `Astronaut with id '${astronaut_id}' not found.`,
      });
    }

    if (!VALID_SOURCES.includes(source)) {
      return res.status(400).json({
        ok: false,
        error: `Invalid source '${source}'. Valid sources: ${VALID_SOURCES.join(', ')}`,
      });
    }

    if (!Array.isArray(readings) || readings.length === 0) {
      return res.status(400).json({
        ok: false,
        error: `Field 'readings' must be a non-empty array of { timestamp, metric, value }.`,
      });
    }

    // Validate all readings before inserting any
    for (let i = 0; i < readings.length; i++) {
      const r = readings[i];
      if (!r || typeof r !== 'object') {
        return res.status(400).json({
          ok: false,
          error: `Reading at index ${i} must be an object.`,
        });
      }
      if (!r.metric || !VALID_METRICS.includes(r.metric)) {
        return res.status(400).json({
          ok: false,
          error: `Unknown metric '${r.metric}' at index ${i}. Valid metrics: ${VALID_METRICS.join(', ')}`,
        });
      }
      const valNum = Number(r.value);
      if (r.value === undefined || r.value === null || Number.isNaN(valNum)) {
        return res.status(400).json({
          ok: false,
          error: `Invalid numeric value '${r.value}' for metric '${r.metric}' at index ${i}.`,
        });
      }
      const tsMs = r.timestamp ? Date.parse(r.timestamp) : Date.now();
      if (Number.isNaN(tsMs)) {
        return res.status(400).json({
          ok: false,
          error: `Invalid ISO timestamp '${r.timestamp}' at index ${i}.`,
        });
      }
    }

    const insertStmt = db.prepare(
      `INSERT INTO ring_readings (astronaut_id, timestamp, metric, value, source)
       VALUES (?, ?, ?, ?, ?)`
    );

    const prevAnchorRow = db
      .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
      .get(astroId);
    const prevDateStr = prevAnchorRow?.maxTs ? prevAnchorRow.maxTs.slice(0, 10) : null;
    const prevChecklist = prevDateStr
      ? db
          .prepare(`SELECT * FROM daily_checklists WHERE astronaut_id = ? AND date = ? LIMIT 1`)
          .get(astroId, prevDateStr)
      : null;

    const ingestTx = db.transaction(() => {
      for (const r of readings) {
        const tsIso = r.timestamp ? new Date(Date.parse(r.timestamp)).toISOString() : new Date().toISOString();
        const dbSource = resolveDbSource(source, r.metric);
        insertStmt.run(astroId, tsIso, r.metric, Number(r.value), dbSource);
      }

      if (source === 'simulation' && prevChecklist) {
        const newAnchorRow = db
          .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
          .get(astroId);
        const newDateStr = newAnchorRow?.maxTs ? newAnchorRow.maxTs.slice(0, 10) : null;
        if (newDateStr && newDateStr !== prevDateStr) {
          db.prepare(
            `INSERT OR IGNORE INTO daily_checklists
             (astronaut_id, date, mood, fatigue, stress, exercise_minutes, fluid_intake_l)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          ).run(
            astroId,
            newDateStr,
            prevChecklist.mood,
            prevChecklist.fatigue,
            prevChecklist.stress,
            prevChecklist.exercise_minutes,
            prevChecklist.fluid_intake_l
          );
        }
      }
    });

    ingestTx();

    // Re-evaluate astronaut after ingesting telemetry
    const alertSummary = syncAlerts(astroId);
    const scoreObj = computeHealthScore(astroId);
    const nowIso = new Date().toISOString();

    db.prepare(
      `INSERT INTO health_scores (astronaut_id, timestamp, score) VALUES (?, ?, ?)`
    ).run(astroId, nowIso, scoreObj.score);

    return res.json({
      ok: true,
      data: {
        astronautId: astroId,
        ingestedCount: readings.length,
        alertSummary,
        healthScore: scoreObj,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
