const assert = require('node:assert/strict');
const { app } = require('../server');
const { seedDatabase } = require('../database/seed');
const { evaluateAll } = require('../services/healthEngine');

console.log('================================================================================');
console.log(' ASTRO-VITAL REST API INTEGRATION TEST SUITE (tests/api.test.js)');
console.log('================================================================================\n');

async function requestJson(baseUrl, path, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const body = await res.json();
  return { status: res.status, body };
}

async function runApiTests() {
  // Re-seed database and run initial evaluateAll() so test run is 100% repeatable
  seedDatabase();
  evaluateAll();

  const server = app.listen(0);
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. GET /api/health-check
    const hc = await requestJson(baseUrl, '/api/health-check');
    assert.equal(hc.status, 200);
    assert.equal(hc.body.status, 'ok');
    console.log('  PASS [01/12] GET /api/health-check -> 200 {"status":"ok"}');

    // 2. GET /api/astronaut/:id/status (and 404 check on unknown astronaut)
    const statusRes = await requestJson(baseUrl, '/api/astronaut/5/status');
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.ok, true);
    assert.equal(statusRes.body.data.astronaut.name, 'Cmdr. Kenji Takahashi');
    assert.equal(statusRes.body.data.vitals.resting_heart_rate.color, 'red');
    assert.equal(statusRes.body.data.healthScore.diagnosisPenalty, 15);

    const notFoundRes = await requestJson(baseUrl, '/api/astronaut/999/status');
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.body.ok, false);
    console.log('  PASS [02/12] GET /api/astronaut/5/status (& 404 on unknown astronaut)');

    // 3. GET /api/astronaut/5/body-parts -> assert Kenji's body-parts show heart and legs red
    const bpRes = await requestJson(baseUrl, '/api/astronaut/5/body-parts');
    assert.equal(bpRes.status, 200);
    assert.equal(bpRes.body.ok, true);
    assert.equal(bpRes.body.data.bodyParts.length, 16);
    const kenjiHeart = bpRes.body.data.bodyParts.find((p) => p.id === 'heart');
    const kenjiLegs = bpRes.body.data.bodyParts.find((p) => p.id === 'legs');
    assert.equal(kenjiHeart.status, 'red', 'Expected Kenji heart to be red');
    assert.equal(kenjiLegs.status, 'red', 'Expected Kenji legs to be red');
    console.log(
      `  PASS [03/12] GET /api/astronaut/5/body-parts -> Kenji heart='${kenjiHeart.status}', legs='${kenjiLegs.status}'`
    );

    // 4. GET /api/astronaut/:id/reports?limit=5
    const repRes = await requestJson(baseUrl, '/api/astronaut/2/reports?limit=5');
    assert.equal(repRes.status, 200);
    assert.equal(repRes.body.ok, true);
    assert.ok(repRes.body.data.reports.length <= 5 && repRes.body.data.reports.length > 0);
    console.log(`  PASS [04/12] GET /api/astronaut/2/reports?limit=5 -> returned ${repRes.body.data.reports.length} newest reports`);

    // 5. GET /api/astronaut/:id/mirror
    const mirrorRes = await requestJson(baseUrl, '/api/astronaut/3/mirror');
    assert.equal(mirrorRes.status, 200);
    assert.equal(mirrorRes.body.ok, true);
    assert.ok(mirrorRes.body.data.status);
    assert.equal(mirrorRes.body.data.bodyParts.length, 16);
    assert.ok(Array.isArray(mirrorRes.body.data.reports));
    assert.ok(mirrorRes.body.data.checklistProgress);
    console.log('  PASS [05/12] GET /api/astronaut/3/mirror -> full Command Center mirror payload verified');

    // 6. POST /api/astronaut/4/checklist -> changes Liam's (ID 4) loggedInToday from false to true
    const crewBefore = await requestJson(baseUrl, '/api/crew?spacecraftId=1');
    const liamBefore = crewBefore.body.data.crew.find((c) => c.id === 4);
    assert.equal(liamBefore.loggedInToday, false, 'Expected Liam loggedInToday=false before POST');

    const postChecklist = await requestJson(baseUrl, '/api/astronaut/4/checklist', {
      method: 'POST',
      body: JSON.stringify({
        mood: 8,
        fatigue: 3,
        stress: 2,
        exercise_minutes: 75,
        fluid_intake_l: 2.5,
      }),
    });
    assert.equal(postChecklist.status, 200);
    assert.equal(postChecklist.body.ok, true);
    assert.equal(postChecklist.body.data.loggedInToday, true);

    const crewAfter = await requestJson(baseUrl, '/api/crew?spacecraftId=1');
    const liamAfter = crewAfter.body.data.crew.find((c) => c.id === 4);
    assert.equal(liamAfter.loggedInToday, true, 'Expected Liam loggedInToday=true after POST');
    console.log('  PASS [06/12] POST /api/astronaut/4/checklist -> changed Liam loggedInToday from false to true');

    // 7. POST /api/astronaut/1/body-part-report -> soreness 7 on left_knee for Elena (ID 1) makes it red and returns advice
    const postSoreness = await requestJson(baseUrl, '/api/astronaut/1/body-part-report', {
      method: 'POST',
      body: JSON.stringify({
        body_part_id: 'left_knee',
        soreness_level: 7,
        note: 'Acute knee pain after treadmill session',
      }),
    });
    assert.equal(postSoreness.status, 200);
    assert.equal(postSoreness.body.ok, true);
    assert.equal(postSoreness.body.data.bodyPart.id, 'left_knee');
    assert.equal(postSoreness.body.data.bodyPart.status, 'red');
    assert.ok(
      typeof postSoreness.body.data.bodyPart.primaryAdvice === 'string' &&
        postSoreness.body.data.bodyPart.primaryAdvice.length > 0
    );
    assert.equal(postSoreness.body.data.healthScore.score, 75);
    console.log(
      `  PASS [07/12] POST /api/astronaut/1/body-part-report -> Elena left_knee='red' with advice & score capped at 75`
    );

    // 8. POST /api/astronaut/:id/symptoms, /actis, and /eva
    const postSymptom = await requestJson(baseUrl, '/api/astronaut/4/symptoms', {
      method: 'POST',
      body: JSON.stringify({ symptom_key: 'nausea', severity: 6, body_part_id: 'abdomen' }),
    });
    assert.equal(postSymptom.status, 200);
    assert.equal(postSymptom.body.ok, true);
    assert.ok(
      postSymptom.body.data.matchedConditions.some(
        (m) => m.conditionId === 'motion_sickness_or_dehydration'
      )
    );

    const postActis = await requestJson(baseUrl, '/api/astronaut/5/actis', {
      method: 'POST',
      body: JSON.stringify({ d_dimer_ng_ml: 840 }),
    });
    assert.equal(postActis.status, 200);
    assert.equal(postActis.body.ok, true);
    assert.equal(postActis.body.data.legsStatus.status, 'red');

    const postEva = await requestJson(baseUrl, '/api/astronaut/6/eva', {
      method: 'POST',
      body: JSON.stringify({
        start_time: new Date(Date.now() - 5 * 3600000).toISOString(),
        end_time: new Date(Date.now() - 1 * 3600000).toISOString(),
      }),
    });
    assert.equal(postEva.status, 200);
    assert.equal(postEva.body.ok, true);
    console.log('  PASS [08/12] POST /api/astronaut/:id/symptoms, /actis, and /eva verified');

    // 9. POST /api/ingest -> valid metric succeeds (200), unknown metric returns 400
    const badIngest = await requestJson(baseUrl, '/api/ingest', {
      method: 'POST',
      body: JSON.stringify({
        astronaut_id: 1,
        source: 'ring',
        readings: [{ timestamp: new Date().toISOString(), metric: 'unknown_fake_metric', value: 99 }],
      }),
    });
    assert.equal(badIngest.status, 400, 'Expected 400 on unknown metric in /api/ingest');
    assert.equal(badIngest.body.ok, false);
    assert.ok(badIngest.body.error.includes('unknown_fake_metric'));

    const goodIngest = await requestJson(baseUrl, '/api/ingest', {
      method: 'POST',
      body: JSON.stringify({
        astronaut_id: 1,
        source: 'ring',
        readings: [{ timestamp: new Date().toISOString(), metric: 'resting_heart_rate', value: 61.5 }],
      }),
    });
    assert.equal(goodIngest.status, 200);
    assert.equal(goodIngest.body.ok, true);
    assert.equal(goodIngest.body.data.ingestedCount, 1);
    console.log('  PASS [09/12] POST /api/ingest -> rejected unknown metric with 400 & accepted valid reading with 200');

    // 10. GET /api/fleet -> shows Spacecraft 2 with cabin_co2_hypercapnia condition
    const fleetRes = await requestJson(baseUrl, '/api/fleet');
    assert.equal(fleetRes.status, 200);
    assert.equal(fleetRes.body.ok, true);
    const sc2 = fleetRes.body.data.spacecraft.find((s) => s.id === 2);
    assert.ok(sc2, 'Expected Spacecraft 2 in /api/fleet');
    assert.ok(
      sc2.spacecraftConditions.some((c) => c.conditionId === 'cabin_co2_hypercapnia'),
      'Expected Spacecraft 2 to show spacecraft-level cabin_co2_hypercapnia condition'
    );
    console.log('  PASS [10/12] GET /api/fleet -> Spacecraft 2 shows spacecraft-wide cabin_co2_hypercapnia condition');

    // 11. GET /api/spacecraft/:id -> returns crew roster + summary
    const scDetailRes = await requestJson(baseUrl, '/api/spacecraft/2');
    assert.equal(scDetailRes.status, 200);
    assert.equal(scDetailRes.body.ok, true);
    assert.equal(scDetailRes.body.data.crewRoster.length, 4);
    assert.ok(
      scDetailRes.body.data.spacecraftConditions.some(
        (c) => c.conditionId === 'cabin_co2_hypercapnia'
      )
    );
    console.log('  PASS [11/14] GET /api/spacecraft/2 -> returned 4 crew members & summary');

    // 12. POST /api/astronaut/:id/directive & POST /api/ingest with source='simulation'
    const dirRes = await requestJson(baseUrl, '/api/astronaut/5/directive', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Schedule Venous Ultrasound',
        detail: 'Confirm ACTIS D-dimer elevation on lower extremities.',
        zone_id: 'lower_limbs',
      }),
    });
    assert.equal(dirRes.status, 200);
    assert.equal(dirRes.body.ok, true);
    assert.ok(dirRes.body.data.message.startsWith('Earth directive:'));

    const simIngest = await requestJson(baseUrl, '/api/ingest', {
      method: 'POST',
      body: JSON.stringify({
        astronaut_id: 1,
        source: 'simulation',
        readings: [
          { timestamp: new Date().toISOString(), metric: 'resting_heart_rate', value: 62 },
          { timestamp: new Date().toISOString(), metric: 'cabin_co2', value: 2.6 },
        ],
      }),
    });
    assert.equal(simIngest.status, 200);
    assert.equal(simIngest.body.ok, true);
    console.log('  PASS [12/14] POST /api/astronaut/:id/directive & POST /api/ingest (source=simulation) verified');

    // 13. POST /api/admin/reset-demo -> 403 when DEMO_MODE is not true, 200 when DEMO_MODE=true
    const prevDemo = process.env.DEMO_MODE;
    process.env.DEMO_MODE = 'false';
    const resetForbidden = await requestJson(baseUrl, '/api/admin/reset-demo', {
      method: 'POST',
    });
    assert.equal(resetForbidden.status, 403);
    assert.equal(resetForbidden.body.ok, false);

    process.env.DEMO_MODE = 'true';
    const resetAllowed = await requestJson(baseUrl, '/api/admin/reset-demo', {
      method: 'POST',
    });
    assert.equal(resetAllowed.status, 200);
    assert.equal(resetAllowed.body.ok, true);
    assert.equal(resetAllowed.body.data.astronautsReset, 8);
    if (prevDemo === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = prevDemo;
    console.log('  PASS [13/14] POST /api/admin/reset-demo -> 403 when DEMO_MODE=false & 200 when DEMO_MODE=true');

    // 14. Re-seed database at end of test so clean seeded state is preserved
    seedDatabase();
    evaluateAll();
    console.log('  PASS [14/14] Database re-seeded and re-evaluated cleanly after API mutation tests.');

    console.log('\nAll 14/14 REST API integration tests passed successfully!');
  } finally {
    server.close();
  }
}

runApiTests().catch((err) => {
  console.error('API Test Suite Failed:', err);
  process.exit(1);
});
