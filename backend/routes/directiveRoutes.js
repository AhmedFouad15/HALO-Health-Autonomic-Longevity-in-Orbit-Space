const express = require('express');
const { db } = require('../database/db');

const router = express.Router();

function getLatestAnchorIso(astronautId) {
  const row = db
    .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
    .get(astronautId);
  const nowMs = Date.now();
  const maxRingMs = row?.maxTs ? new Date(row.maxTs).getTime() : 0;
  return new Date(Math.max(nowMs, maxRingMs + 1000)).toISOString();
}

// ============================================================================
// POST /api/astronaut/:id/directive
// Body: { title, detail, zone_id }
// Saves a report_log row with type 'note' starting with "Earth directive:"
// ============================================================================

router.post('/:id/directive', (req, res) => {
  try {
    const astroId = Number(req.params.id);
    if (!Number.isInteger(astroId) || astroId <= 0) {
      return res.status(404).json({
        ok: false,
        error: `Astronaut with id '${req.params.id}' not found.`,
      });
    }

    const astro = db
      .prepare(`SELECT id, name FROM astronauts WHERE id = ?`)
      .get(astroId);
    if (!astro) {
      return res.status(404).json({
        ok: false,
        error: `Astronaut with id '${req.params.id}' not found.`,
      });
    }

    const { title = '', detail = '', zone_id = null } = req.body || {};
    const cleanTitle = String(title).trim();
    const cleanDetail = String(detail).trim();

    if (!cleanTitle || !cleanDetail) {
      return res.status(400).json({
        ok: false,
        error: `Fields 'title' and 'detail' are required and must be non-empty strings.`,
      });
    }

    const nowIso = getLatestAnchorIso(astro.id);
    const zoneTag = zone_id && zone_id !== 'all' ? ` (${zone_id})` : '';
    const message = `Earth directive:${zoneTag} ${cleanTitle} — ${cleanDetail}`;

    const info = db
      .prepare(
        `INSERT INTO report_log (astronaut_id, timestamp, type, message) VALUES (?, ?, 'note', ?)`
      )
      .run(astro.id, nowIso, message);

    return res.json({
      ok: true,
      data: {
        id: info.lastInsertRowid,
        astronaut_id: astro.id,
        timestamp: nowIso,
        type: 'note',
        message,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
