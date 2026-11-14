const assert = require('node:assert/strict');
const { db } = require('../database/db');
const { seedDatabase } = require('../database/seed');
const {
  getBodyPartStatus,
  computeHealthScore,
  evaluateAll,
} = require('../services/healthEngine');

console.log('================================================================================');
console.log(' ASTRO-VITAL HEALTH ENGINE TEST SUITE');
console.log('================================================================================\n');

// Ensure a clean seeded state before testing evaluateAll()
seedDatabase();

// Run 1: First full evaluation across all 8 astronauts
const evalResults1 = evaluateAll();
const alertCountAfterRun1 = db.prepare(`SELECT COUNT(*) AS cnt FROM alerts`).get().cnt;

const bodyStatusesByAstro = {};
const scoresByAstro = {};

console.log('--------------------------------------------------------------------------------');
console.log(' CREW HEALTH SUMMARY (NAME | SCORE | PENALTY | CAP | NON-GREEN BODY PARTS)');
console.log('--------------------------------------------------------------------------------');

for (const res of evalResults1) {
  const bodyMap = getBodyPartStatus(res.astronautId);
  const scoreObj = computeHealthScore(res.astronautId);
  bodyStatusesByAstro[res.astronautId] = bodyMap;
  scoresByAstro[res.astronautId] = scoreObj;

  const nonGreenParts = Object.values(bodyMap)
    .filter((p) => p.status !== 'green')
    .map((p) => `${p.id}:${p.status}`);

  console.log(
    `[${res.astronautId}] ${res.name.padEnd(23)} | Score: ${String(scoreObj.score).padEnd(5)} | Penalty: -${String(
      scoreObj.diagnosisPenalty
    ).padEnd(2)} | Cap: ${scoreObj.capApplied || 'None'}`
  );
  console.log(
    `    Non-Green (${nonGreenParts.length}): ${nonGreenParts.length > 0 ? nonGreenParts.join(', ') : 'None (All Green)'}`
  );
}
console.log('');

// ============================================================================
// REQUIRED ASSERTIONS
// ============================================================================

console.log('--------------------------------------------------------------------------------');
console.log(' VERIFYING REQUIRED CLINICAL, CONDITION COLORING, SCORE CAP & IDEMPOTENCY');
console.log('--------------------------------------------------------------------------------');

// 1. Elena (ID 1) and Liam (ID 4) on Spacecraft 1 must still be 100 with 0 non-green parts
for (const healthyId of [1, 4]) {
  const nonGreen = Object.values(bodyStatusesByAstro[healthyId]).filter(
    (p) => p.status !== 'green'
  );
  assert.equal(scoresByAstro[healthyId].score, 100, `Expected ID ${healthyId} score 100`);
  assert.equal(scoresByAstro[healthyId].diagnosisPenalty, 0);
  assert.equal(scoresByAstro[healthyId].capApplied, null);
  assert.equal(nonGreen.length, 0, `Expected ID ${healthyId} to have 0 non-green parts`);
}
console.log(
  '  PASS [01/09]: Elena (ID 1) and Liam (ID 4) have score 100, penalty 0, cap null, and 0 non-green body parts.'
);

// 2. Marcus (ID 2 - Sleep-deprived): brain is red (< 5.5h sleep), and capApplied must be null (since uncapped <= 75)
const sleepBrainStatus = bodyStatusesByAstro[2].brain.status;
assert.equal(sleepBrainStatus, 'red', 'Expected Marcus brain to be red due to < 5.5h sleep');
assert.equal(
  scoresByAstro[2].capApplied,
  null,
  `Expected Marcus capApplied to be null because uncapped score (${scoresByAstro[2].uncappedScore}) <= 75`
);
console.log(
  `  PASS [02/09]: Marcus (ID 2) has brain='${sleepBrainStatus}', score=${scoresByAstro[2].score} (penalty -${scoresByAstro[2].diagnosisPenalty}), and capApplied=null.`
);

// 3. Aria (ID 3 - Radiation spike): brain and eyes are red, >= 3 red parts caps score at 65
assert.equal(bodyStatusesByAstro[3].brain.status, 'red');
assert.equal(bodyStatusesByAstro[3].eyes.status, 'red');
assert.equal(scoresByAstro[3].score, 65);
assert.ok(scoresByAstro[3].capApplied && scoresByAstro[3].capApplied.includes('65'));
console.log(
  `  PASS [03/09]: Aria (ID 3) has brain='red', eyes='red', score=${scoresByAstro[3].score}, capApplied='${scoresByAstro[3].capApplied}'.`
);

// 4. Kenji (ID 5 - Heart + VTE + Hypoxia + CO2): heart is red, legs is red, diagnosisPenalty capped at 15
assert.equal(bodyStatusesByAstro[5].heart.status, 'red');
assert.equal(bodyStatusesByAstro[5].legs.status, 'red');
assert.equal(scoresByAstro[5].diagnosisPenalty, 15);
console.log(
  `  PASS [04/09]: Kenji (ID 5) has heart='red', legs='red', diagnosisPenalty=-${scoresByAstro[5].diagnosisPenalty}, score=${scoresByAstro[5].score}.`
);

// 5. Sofia (ID 6 - EVA decompression_sickness + cabin_co2): must have a non-green body part (left_shoulder red) and score < 100
const sofiaNonGreen = Object.values(bodyStatusesByAstro[6]).filter(
  (p) => p.status !== 'green'
);
assert.ok(sofiaNonGreen.length > 0, 'Expected Sofia to have non-green body parts');
assert.equal(
  bodyStatusesByAstro[6].left_shoulder.status,
  'red',
  'Expected Sofia left_shoulder (named in symptom_log) to be red'
);
assert.ok(scoresByAstro[6].score < 100, `Expected Sofia score < 100, got ${scoresByAstro[6].score}`);
assert.equal(scoresByAstro[6].score, 75, 'Expected Sofia (1 red body part) to be capped at 75');
assert.ok(scoresByAstro[6].capApplied && scoresByAstro[6].capApplied.includes('75'));
console.log(
  `  PASS [05/09]: Sofia (ID 6) has ${sofiaNonGreen.length} non-green parts (left_shoulder='red') and score=${scoresByAstro[6].score} (< 100, ${scoresByAstro[6].capApplied}).`
);

// 6. Mateo (ID 7 - Low exercise deconditioning + cabin_co2): must have only legs, heart, and head yellow (3 non-green parts), and score < 100
const mateoNonGreen = Object.values(bodyStatusesByAstro[7]).filter(
  (p) => p.status !== 'green'
);
assert.equal(bodyStatusesByAstro[7].legs.status, 'yellow');
assert.equal(bodyStatusesByAstro[7].heart.status, 'yellow');
assert.equal(bodyStatusesByAstro[7].head.status, 'yellow');
assert.equal(mateoNonGreen.length, 3, 'Expected Mateo to have only 3 yellow parts (head, heart, legs)');
assert.ok(scoresByAstro[7].score < 100);
console.log(
  `  PASS [06/09]: Mateo (ID 7) has legs='${bodyStatusesByAstro[7].legs.status}', heart='${bodyStatusesByAstro[7].heart.status}', head='${bodyStatusesByAstro[7].head.status}' (${mateoNonGreen.length} non-green parts), and score=${scoresByAstro[7].score}.`
);

// 7. Chloe (ID 8) and EVERY Spacecraft 2 astronaut (IDs 5, 6, 7, 8) must show head yellow or worse
for (const sc2AstroId of [5, 6, 7, 8]) {
  const headStatus = bodyStatusesByAstro[sc2AstroId].head.status;
  assert.ok(
    headStatus === 'yellow' || headStatus === 'red',
    `Expected Spacecraft 2 astronaut ID ${sc2AstroId} head to be yellow or red, got ${headStatus}`
  );
}
assert.ok(scoresByAstro[8].score < 100, 'Expected Chloe score < 100 due to cabin_co2 penalty');
console.log(
  `  PASS [07/09]: Chloe (ID 8, score=${scoresByAstro[8].score}) and all Spacecraft 2 astronauts show head='yellow' or worse.`
);

// 8. Multi-condition ranking on Kenji's lungs verified
const kenjiLungs = bodyStatusesByAstro[5].lungs;
assert.ok(kenjiLungs.conditions.length >= 2);
assert.equal(kenjiLungs.conditions[0].severity, 'red');
assert.equal(
  kenjiLungs.primaryAdvice,
  kenjiLungs.conditions[0].guidanceSteps.join(' ')
);
console.log(
  `  PASS [08/09]: Multi-condition ranking on Kenji's lungs verified (${kenjiLungs.conditions.map((c) => `${c.conditionId}:${c.severity}:${c.confidence}`).join(' > ')}).`
);

// 9. Running evaluateAll() a second time creates NO duplicate alerts
const evalResults2 = evaluateAll();
const alertCountAfterRun2 = db.prepare(`SELECT COUNT(*) AS cnt FROM alerts`).get().cnt;
const newlyOpenedInRun2 = evalResults2.reduce(
  (sum, r) => sum + r.alertSummary.opened,
  0
);
assert.equal(alertCountAfterRun2, alertCountAfterRun1);
assert.equal(newlyOpenedInRun2, 0);
console.log(
  `  PASS [09/09]: Running evaluateAll() twice created 0 duplicate alerts (total alerts stayed at ${alertCountAfterRun2}).`
);

console.log('\nAll 9/9 Health Engine assertions passed successfully!');
