const express = require('express');
const { db } = require('../database/db');
const {
  getBodyPartStatus,
  computeHealthScore,
} = require('../services/healthEngine');
const { matchConditions } = require('../services/diagnosisEngine');

const router = express.Router();

const STATUS_SEVERITY = { green: 0, yellow: 1, red: 2 };

function getLatestAnchorDateStr(astronautId) {
  const row = db
    .prepare(`SELECT MAX(timestamp) AS maxTs FROM ring_readings WHERE astronaut_id = ?`)
    .get(astronautId);
  return row?.maxTs ? row.maxTs.slice(0, 10) : new Date().toISOString().slice(0, 10);
}

function buildCrewMemberItem(astro) {
  const todayStr = getLatestAnchorDateStr(astro.id);
  const todayChecklist = db
    .prepare(`SELECT id FROM daily_checklists WHERE astronaut_id = ? AND date = ? LIMIT 1`)
    .get(astro.id, todayStr);

  const scoreObj = computeHealthScore(astro.id);
  const bodyMap = getBodyPartStatus(astro.id);

  let worstBodyStatus = 'green';
  for (const part of Object.values(bodyMap)) {
    if (STATUS_SEVERITY[part.status] > STATUS_SEVERITY[worstBodyStatus]) {
      worstBodyStatus = part.status;
    }
  }

  return {
    id: astro.id,
    name: astro.name,
    ringId: astro.ring_id,
    spacecraftId: astro.spacecraft_id,
    loggedInToday: Boolean(todayChecklist),
    score: scoreObj.score,
    worstBodyPartStatus: worstBodyStatus,
  };
}

function buildSpacecraftSummary(spacecraft) {
  const crewRows = db
    .prepare(`SELECT * FROM astronauts WHERE spacecraft_id = ? ORDER BY id ASC`)
    .all(spacecraft.id);

  const crewRoster = [];
  let loggedInCount = 0;
  let scoreSum = 0;
  let yellowAlerts = 0;
  let redAlerts = 0;

  // Track conditions matched per crew member to find spacecraft-level conditions (matched by EVERY crew member)
  const conditionCounts = {};
  const conditionMeta = {};

  for (const astro of crewRows) {
    const item = buildCrewMemberItem(astro);
    crewRoster.push(item);

    if (item.loggedInToday) loggedInCount++;
    scoreSum += item.score;

    // Count active alerts (or non-green body parts) by color for this astronaut
    const bodyMap = getBodyPartStatus(astro.id);
    for (const part of Object.values(bodyMap)) {
      if (part.status === 'yellow') yellowAlerts++;
      if (part.status === 'red') redAlerts++;
    }

    const matches = matchConditions(astro.id);
    const seenForAstro = new Set();
    for (const m of matches) {
      if (!seenForAstro.has(m.conditionId)) {
        seenForAstro.add(m.conditionId);
        conditionCounts[m.conditionId] = (conditionCounts[m.conditionId] || 0) + 1;
        conditionMeta[m.conditionId] = {
          conditionId: m.conditionId,
          name: m.name,
          severity: m.severity,
          stage: m.stage,
          evidenceLevel: m.evidenceLevel,
          guidanceSteps: m.guidanceSteps,
        };
      }
    }
  }

  const crewCount = crewRows.length;
  const averageScore =
    crewCount > 0 ? Math.round((scoreSum / crewCount) * 10) / 10 : 0;

  // A condition matched for EVERY crew member on this spacecraft (e.g. cabin_co2_hypercapnia on Spacecraft 2)
  const spacecraftConditions = [];
  if (crewCount > 0) {
    for (const [condId, cnt] of Object.entries(conditionCounts)) {
      if (cnt === crewCount) {
        spacecraftConditions.push(conditionMeta[condId]);
      }
    }
  }

  return {
    id: spacecraft.id,
    name: spacecraft.name,
    missionStartDate: spacecraft.mission_start_date,
    crewCount,
    loggedInToday: loggedInCount,
    averageScore,
    activeAlertCounts: {
      yellow: yellowAlerts,
      red: redAlerts,
      total: yellowAlerts + redAlerts,
    },
    spacecraftConditions,
    crewRoster,
  };
}

// ============================================================================
// 1. GET /api/crew?spacecraftId=
// ============================================================================

router.get('/crew', (req, res) => {
  try {
    const { spacecraftId } = req.query;
    let crewRows;

    if (spacecraftId !== undefined && spacecraftId !== '') {
      const scId = Number(spacecraftId);
      if (!Number.isInteger(scId) || scId <= 0) {
        return res.status(400).json({
          ok: false,
          error: `Query parameter 'spacecraftId' must be a positive integer.`,
        });
      }
      const scExists = db.prepare(`SELECT id FROM spacecraft WHERE id = ?`).get(scId);
      if (!scExists) {
        return res.status(404).json({
          ok: false,
          error: `Spacecraft with id '${spacecraftId}' not found.`,
        });
      }
      crewRows = db
        .prepare(`SELECT * FROM astronauts WHERE spacecraft_id = ? ORDER BY id ASC`)
        .all(scId);
    } else {
      crewRows = db.prepare(`SELECT * FROM astronauts ORDER BY id ASC`).all();
    }

    const crew = crewRows.map(buildCrewMemberItem);
    return res.json({ ok: true, data: { count: crew.length, crew } });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 2. GET /api/fleet
// ============================================================================

router.get('/fleet', (req, res) => {
  try {
    const spacecraftRows = db.prepare(`SELECT * FROM spacecraft ORDER BY id ASC`).all();
    const spacecraftSummaries = spacecraftRows.map((sc) => {
      const summary = buildSpacecraftSummary(sc);
      // For /api/fleet overview, return summary fields
      return {
        id: summary.id,
        name: summary.name,
        missionStartDate: summary.missionStartDate,
        crewCount: summary.crewCount,
        loggedInToday: summary.loggedInToday,
        averageScore: summary.averageScore,
        activeAlertCounts: summary.activeAlertCounts,
        spacecraftConditions: summary.spacecraftConditions,
      };
    });

    const totalCrew = spacecraftSummaries.reduce((acc, s) => acc + s.crewCount, 0);
    const totalLoggedIn = spacecraftSummaries.reduce((acc, s) => acc + s.loggedInToday, 0);
    const fleetAverageScore =
      spacecraftSummaries.length > 0
        ? Math.round(
            (spacecraftSummaries.reduce((acc, s) => acc + s.averageScore, 0) /
              spacecraftSummaries.length) *
              10
          ) / 10
        : 0;

    return res.json({
      ok: true,
      data: {
        totalSpacecraft: spacecraftSummaries.length,
        totalCrew,
        totalLoggedInToday: totalLoggedIn,
        fleetAverageScore,
        spacecraft: spacecraftSummaries,
      },
    });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// ============================================================================
// 3. GET /api/spacecraft/:id
// ============================================================================

router.get('/spacecraft/:id', (req, res) => {
  try {
    const scId = Number(req.params.id);
    if (!Number.isInteger(scId) || scId <= 0) {
      return res.status(404).json({
        ok: false,
        error: `Spacecraft with id '${req.params.id}' not found.`,
      });
    }

    const sc = db.prepare(`SELECT * FROM spacecraft WHERE id = ?`).get(scId);
    if (!sc) {
      return res.status(404).json({
        ok: false,
        error: `Spacecraft with id '${req.params.id}' not found.`,
      });
    }

    const summaryWithRoster = buildSpacecraftSummary(sc);
    return res.json({ ok: true, data: summaryWithRoster });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
