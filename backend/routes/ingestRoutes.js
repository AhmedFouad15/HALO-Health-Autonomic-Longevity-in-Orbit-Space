const express = require('express');
const { db } = require('../database/db');
const { METRIC_THRESHOLDS } = require('../config/thresholds');
const { computeHealthScore, syncAlerts } = require('../services/healthEngine');

const router = express.Router();
const VALID_METRICS = Object.keys(METRIC_THRESHOLDS);
const VALID_SOURCES = ['ring', 'spacecraft_sensor', 'habitat_sensor'];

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

    const ingestTx = db.transaction(() => {
      for (const r of readings) {
        const tsIso = r.timestamp ? new Date(Date.parse(r.timestamp)).toISOString() : new Date().toISOString();
        insertStmt.run(astroId, tsIso, r.metric, Number(r.value), source);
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
