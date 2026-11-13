const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { initDatabase } = require('../database/db');
const { evaluateMetric, BODY_PART_MAP } = require('../config/thresholds');
const { CONDITIONS } = require('../config/conditions');

console.log('Running ASTRO-VITAL Database Schema & Diagnosis Data-Model Test...\n');

// Create a temporary in-memory SQLite database so we do not pollute the real file
const memDb = new Database(':memory:');
initDatabase(memDb);

// 1. spacecraft
memDb
  .prepare(`INSERT INTO spacecraft (name, mission_start_date) VALUES (?, ?)`)
  .run('Artemis IV Lunar Gateway', '2026-06-01');
const spacecraftRow = memDb.prepare(`SELECT * FROM spacecraft WHERE id = 1`).get();
assert.equal(spacecraftRow.name, 'Artemis IV Lunar Gateway');
console.log('  PASS [01/14] spacecraft: inserted & read back ->', spacecraftRow.name);

// 2. astronauts
memDb
  .prepare(`INSERT INTO astronauts (name, spacecraft_id, ring_id) VALUES (?, ?, ?)`)
  .run('Cmdr. Elena Vance', spacecraftRow.id, 'OURA-GEN4-001');
const astronautRow = memDb.prepare(`SELECT * FROM astronauts WHERE id = 1`).get();
assert.equal(astronautRow.ring_id, 'OURA-GEN4-001');
console.log('  PASS [02/14] astronauts: inserted & read back ->', astronautRow.name);

// 3. ring_readings (standard ring metric + new 'cabin_co2' with source 'habitat_sensor')
memDb
  .prepare(
    `INSERT INTO ring_readings (astronaut_id, timestamp, metric, value, source)
     VALUES (?, ?, ?, ?, ?)`
  )
  .run(astronautRow.id, '2026-11-13T08:00:00Z', 'resting_heart_rate', 64.5, 'ring');
memDb
  .prepare(
    `INSERT INTO ring_readings (astronaut_id, timestamp, metric, value, source)
     VALUES (?, ?, ?, ?, ?)`
  )
  .run(astronautRow.id, '2026-11-13T08:05:00Z', 'cabin_co2', 4.2, 'habitat_sensor');

const readingRow = memDb.prepare(`SELECT * FROM ring_readings WHERE id = 1`).get();
const co2Row = memDb.prepare(`SELECT * FROM ring_readings WHERE id = 2`).get();
assert.equal(readingRow.metric, 'resting_heart_rate');
assert.equal(co2Row.metric, 'cabin_co2');
assert.equal(co2Row.source, 'habitat_sensor');
assert.equal(evaluateMetric('cabin_co2', co2Row.value), 'yellow');
console.log(
  '  PASS [03/14] ring_readings (including cabin_co2 from habitat_sensor): inserted & read back ->',
  `${co2Row.metric} = ${co2Row.value} mmHg`
);

// 4. sleep_sessions
memDb
  .prepare(
    `INSERT INTO sleep_sessions (astronaut_id, date, duration_hours, deep_sleep_pct, rem_sleep_pct, sleep_efficiency)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
  .run(astronautRow.id, '2026-11-13', 7.8, 19.5, 22.0, 91.0);
const sleepRow = memDb.prepare(`SELECT * FROM sleep_sessions WHERE id = 1`).get();
assert.equal(sleepRow.duration_hours, 7.8);
console.log('  PASS [04/14] sleep_sessions: inserted & read back ->', `${sleepRow.duration_hours} hrs`);

// 5. daily_checklists (with optional exercise_minutes and fluid_intake_l)
memDb
  .prepare(
    `INSERT INTO daily_checklists (astronaut_id, date, mood, fatigue, stress, exercise_minutes, fluid_intake_l)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
  .run(astronautRow.id, '2026-11-13', 8, 3, 2, 75, 2.4);
const checklistRow = memDb.prepare(`SELECT * FROM daily_checklists WHERE id = 1`).get();
assert.equal(checklistRow.mood, 8);
assert.equal(checklistRow.exercise_minutes, 75);
assert.equal(checklistRow.fluid_intake_l, 2.4);
console.log(
  '  PASS [05/14] daily_checklists (with exercise_minutes & fluid_intake_l): inserted & read back ->',
  `exercise=${checklistRow.exercise_minutes}m, fluid=${checklistRow.fluid_intake_l}L`
);

// 6. body_part_reports (testing new 'legs' body part)
assert.ok(BODY_PART_MAP.legs, 'Expected legs in BODY_PART_MAP');
memDb
  .prepare(
    `INSERT INTO body_part_reports (astronaut_id, body_part_id, soreness_level, note, timestamp)
     VALUES (?, ?, ?, ?, ?)`
  )
  .run(astronautRow.id, 'legs', 5, 'Mild calf tightness after ARED session', '2026-11-13T08:15:00Z');
const sorenessRow = memDb.prepare(`SELECT * FROM body_part_reports WHERE id = 1`).get();
assert.equal(sorenessRow.body_part_id, 'legs');
assert.equal(sorenessRow.soreness_level, 5);
console.log('  PASS [06/14] body_part_reports (including legs): inserted & read back ->', `${sorenessRow.body_part_id} soreness=${sorenessRow.soreness_level}`);

// 7. alerts
memDb
  .prepare(
    `INSERT INTO alerts (astronaut_id, body_part_id, status, metric, reason, state, created_at, resolved_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
  .run(
    astronautRow.id,
    'legs',
    'yellow',
    'd_dimer',
    'D-dimer elevated at 620 ng/mL',
    'active',
    '2026-11-13T08:15:00Z',
    null
  );
const alertRow = memDb.prepare(`SELECT * FROM alerts WHERE id = 1`).get();
assert.equal(alertRow.body_part_id, 'legs');
assert.equal(alertRow.status, 'yellow');
console.log('  PASS [07/14] alerts: inserted & read back ->', `${alertRow.body_part_id} [${alertRow.status}/${alertRow.state}]`);

// 8. health_scores
memDb
  .prepare(`INSERT INTO health_scores (astronaut_id, timestamp, score) VALUES (?, ?, ?)`)
  .run(astronautRow.id, '2026-11-13T08:20:00Z', 92.5);
const scoreRow = memDb.prepare(`SELECT * FROM health_scores WHERE id = 1`).get();
assert.equal(scoreRow.score, 92.5);
console.log('  PASS [08/14] health_scores: inserted & read back ->', `score=${scoreRow.score}`);

// 9. report_log
memDb
  .prepare(`INSERT INTO report_log (astronaut_id, timestamp, type, message) VALUES (?, ?, ?, ?)`)
  .run(
    astronautRow.id,
    '2026-11-13T08:20:00Z',
    'checklist_complete',
    'Cmdr. Elena Vance completed daily Blueprint check-in.'
  );
const logRow = memDb.prepare(`SELECT * FROM report_log WHERE id = 1`).get();
assert.equal(logRow.type, 'checklist_complete');
console.log('  PASS [09/14] report_log: inserted & read back ->', `[${logRow.type}] ${logRow.message}`);

// 10. symptom_logs (both with body_part_id and nullable body_part_id)
memDb
  .prepare(
    `INSERT INTO symptom_logs (astronaut_id, timestamp, symptom_key, severity, body_part_id)
     VALUES (?, ?, ?, ?, ?)`
  )
  .run(astronautRow.id, '2026-11-13T09:00:00Z', 'headache', 6, 'head');
memDb
  .prepare(
    `INSERT INTO symptom_logs (astronaut_id, timestamp, symptom_key, severity, body_part_id)
     VALUES (?, ?, ?, ?, ?)`
  )
  .run(astronautRow.id, '2026-11-13T09:05:00Z', 'nausea', 4, null);
const symptomRows = memDb.prepare(`SELECT * FROM symptom_logs ORDER BY id ASC`).all();
assert.equal(symptomRows.length, 2);
assert.equal(symptomRows[0].symptom_key, 'headache');
assert.equal(symptomRows[0].body_part_id, 'head');
assert.equal(symptomRows[1].body_part_id, null);
console.log('  PASS [10/14] symptom_logs (with & without body_part_id): inserted & read back ->', `${symptomRows[0].symptom_key} (${symptomRows[0].severity}/10)`);

// 11. eva_events
memDb
  .prepare(
    `INSERT INTO eva_events (astronaut_id, start_time, end_time)
     VALUES (?, ?, ?)`
  )
  .run(astronautRow.id, '2026-11-13T01:00:00Z', '2026-11-13T07:30:00Z');
const evaRow = memDb.prepare(`SELECT * FROM eva_events WHERE id = 1`).get();
assert.equal(evaRow.start_time, '2026-11-13T01:00:00Z');
console.log('  PASS [11/14] eva_events: inserted & read back ->', `${evaRow.start_time} to ${evaRow.end_time}`);

// 12. actis_tests
memDb
  .prepare(
    `INSERT INTO actis_tests (astronaut_id, timestamp, d_dimer_ng_ml)
     VALUES (?, ?, ?)`
  )
  .run(astronautRow.id, '2026-11-13T10:00:00Z', 640.5);
const actisRow = memDb.prepare(`SELECT * FROM actis_tests WHERE id = 1`).get();
assert.equal(actisRow.d_dimer_ng_ml, 640.5);
assert.equal(evaluateMetric('d_dimer', actisRow.d_dimer_ng_ml), 'yellow');
assert.equal(evaluateMetric('d_dimer', 1050), 'red');
console.log('  PASS [12/14] actis_tests & d_dimer threshold: inserted & read back ->', `d_dimer = ${actisRow.d_dimer_ng_ml} ng/mL`);

// 13. Verify config/conditions.js structure (10 Tier-1 + 1 Tier-2 = 11 conditions)
assert.equal(CONDITIONS.length, 11);
const vte = CONDITIONS.find((c) => c.id === 'venous_thromboembolism');
const sans = CONDITIONS.find((c) => c.id === 'sans');
assert.equal(vte.tier, 1);
assert.equal(vte.outcomeType, 'needs_confirmation');
assert.equal(sans.tier, 2);
assert.equal(sans.outcomeType, 'needs_confirmation');
console.log('  PASS [13/14] config/conditions.js: verified 11 conditions (VTE & SANS marked needs_confirmation)');

// 14. Verify all conditions have required keys
for (const c of CONDITIONS) {
  assert.ok(c.id && c.name && c.nasaRisk && c.trigger && Array.isArray(c.guidanceSteps));
  assert.equal(typeof c.verify, 'boolean');
}
console.log('  PASS [14/14] config/conditions.js: schema & verify flags validated on all conditions.');

memDb.close();
console.log('\nAll 14/14 database & diagnosis configuration assertions passed!');
