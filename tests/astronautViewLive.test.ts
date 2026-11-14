import assert from 'node:assert/strict';
import { spawn, ChildProcess } from 'node:child_process';
import path from 'node:path';
import {
  fetchAstronautMirror,
  fetchCrew,
  getBackendConnectionState,
  postResetDemo,
} from '../src/services/backendApi';
import {
  mapMirrorToAstronautRecord,
  runSimulationScenario,
} from '../src/services/backendAdapter';
import {
  getLocalVitalsTracking,
  reportZoneSoreness,
  resolveZoneAnomaly,
  saveChecklistAndTelemetry,
  submitActisResult,
  submitEvaLog,
  submitSymptomCheck,
} from '../src/services/haloService';
import { AnatomicalZoneId } from '../src/types/halo';
import { User } from 'firebase/auth';

process.env.DEMO_MODE = 'true';
process.env.VITE_API_BASE_URL = 'http://127.0.0.1:3001';

const DEMO_USER = {
  uid: 'demo-operator',
  email: 'demo-operator@halo.space',
  displayName: 'Flight Operator',
} as unknown as User;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForBackendReady(timeoutMs = 8000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch('http://127.0.0.1:3001/api/health-check');
      if (res.ok) return;
    } catch {
      // retry
    }
    await sleep(150);
  }
  throw new Error('Backend on port 3001 did not become ready within timeout.');
}

function startBackendProcess(): ChildProcess {
  const backendDir = path.resolve(process.cwd(), 'backend');
  const child = spawn(process.execPath, ['server.js'], {
    cwd: backendDir,
    env: { ...process.env, PORT: '3001', DEMO_MODE: 'true' },
    stdio: 'pipe',
  });
  return child;
}

function formatZoneSummary(zoneStatuses: Record<AnatomicalZoneId, { severity: string }>): string {
  const nonNominal = Object.entries(zoneStatuses)
    .filter(([, z]) => z.severity !== 'nominal')
    .map(([id, z]) => `${id}:${z.severity}`);
  return nonNominal.length > 0 ? nonNominal.join(', ') : 'ALL 7 ZONES NOMINAL';
}

function formatPartSummary(
  parts: Array<{ id: string; status: string }> | undefined
): string {
  const nonGreen = (parts || [])
    .filter((p) => p.status !== 'green')
    .map((p) => `${p.id}:${p.status}`);
  return nonGreen.length > 0 ? nonGreen.join(', ') : 'ALL 16 PARTS GREEN';
}

async function runLiveVerification() {
  console.log('================================================================================');
  console.log(' STAGE 3 CHECKPOINT (c) — ASTRONAUT VIEW LIVE BACKEND VERIFICATION SUITE');
  console.log('================================================================================\n');

  let backendProc: ChildProcess | null = startBackendProcess();
  try {
    await waitForBackendReady();

    // -------------------------------------------------------------------------
    // 0. FIRST: POST /api/admin/reset-demo & verify Liam (4) and Chloe (8)
    // -------------------------------------------------------------------------
    const resetRes = await postResetDemo();
    assert.equal(resetRes.reset, true);
    assert.equal(resetRes.astronautsReset, 8);

    const crewPayload = await fetchCrew();
    const notLoggedIn = crewPayload.crew.filter((c) => !c.loggedInToday);
    const loggedIn = crewPayload.crew.filter((c) => c.loggedInToday);

    console.log('--- [PRE-CHECK] POST /api/admin/reset-demo (DEMO_MODE=true) ---');
    console.log(
      `Total Crew: ${crewPayload.totalCrew} | Logged In Today (${loggedIn.length}): ${loggedIn
        .map((c) => `[${c.id}] ${c.name}`)
        .join(', ')}`
    );
    console.log(
      `Not Logged In Today (${notLoggedIn.length}): ${notLoggedIn
        .map((c) => `[${c.id}] ${c.name}`)
        .join(', ')}\n`
    );

    assert.deepEqual(
      notLoggedIn.map((c) => c.id),
      [4, 8],
      'Liam (ID 4) and Chloe (ID 8) must be the ONLY two astronauts not logged in today after reset'
    );

    // -------------------------------------------------------------------------
    // (a) KENJI (ID 5): heart, lungs, legs red & VTE possible_needs_ultrasound
    // -------------------------------------------------------------------------
    console.log('--- [TEST (a)] Kenji (ID 5) — 3D Zones, Body Parts & VTE Diagnostics ---');
    const kenjiMirror = await fetchAstronautMirror(5);
    const kenji = mapMirrorToAstronautRecord(kenjiMirror);

    const kenjiHeart = kenji.bodyParts?.find((p) => p.id === 'heart');
    const kenjiLungs = kenji.bodyParts?.find((p) => p.id === 'lungs');
    const kenjiLegs = kenji.bodyParts?.find((p) => p.id === 'legs');

    assert.equal(kenjiHeart?.status, 'red');
    assert.equal(kenjiLungs?.status, 'red');
    assert.equal(kenjiLegs?.status, 'red');
    assert.equal(kenji.zoneStatuses.cardiopulmonary.severity, 'critical');
    assert.equal(kenji.zoneStatuses.lower_limbs.severity, 'critical');

    const vteCond = kenji.zoneStatuses.lower_limbs.conditions?.find(
      (c) => c.conditionId === 'venous_thromboembolism'
    );
    assert.ok(vteCond, 'Kenji lower_limbs must include venous_thromboembolism condition');
    assert.equal(vteCond.stage, 'possible_needs_ultrasound');
    assert.equal(vteCond.evidenceLevel, 'unsourced_pasted_document');
    assert.ok(
      vteCond.evidenceMissing.includes('ultrasound confirmation'),
      'VTE must list ultrasound confirmation in evidenceMissing'
    );

    console.log(
      `Kenji Score: ${kenji.healthScore} (Penalty: -${kenji.diagnosisPenalty}, Cap: ${kenji.capApplied})`
    );
    console.log(`Kenji 16 Body Parts: ${formatPartSummary(kenji.bodyParts)}`);
    console.log(`Kenji 7 3D Zones:    ${formatZoneSummary(kenji.zoneStatuses)}`);
    console.log(
      `Kenji Lower Limbs Condition: ${vteCond.name} | stage=${vteCond.stage} | confidence=${vteCond.confidence} | evidenceLevel=${vteCond.evidenceLevel} ("Protocol reference, pending verification") | evidenceMissing=[${vteCond.evidenceMissing.join(', ')}]\n`
    );

    // -------------------------------------------------------------------------
    // (b) MARCUS (ID 2): brain highlighted with behavioral_circadian_strain
    // -------------------------------------------------------------------------
    console.log('--- [TEST (b)] Marcus (ID 2) — Brain & Behavioral Circadian Strain ---');
    const marcusMirror = await fetchAstronautMirror(2);
    const marcus = mapMirrorToAstronautRecord(marcusMirror);

    const marcusBrain = marcus.bodyParts?.find((p) => p.id === 'brain');
    assert.equal(marcusBrain?.status, 'yellow');
    assert.equal(marcus.zoneStatuses.cranial_ocular.severity, 'caution');

    const strainCond = marcus.zoneStatuses.cranial_ocular.conditions?.find(
      (c) => c.conditionId === 'behavioral_circadian_strain'
    );
    assert.ok(strainCond, 'Marcus cranial_ocular must include behavioral_circadian_strain');
    assert.equal(strainCond.stage, 'active_advisory');

    console.log(
      `Marcus Score: ${marcus.healthScore} (Penalty: -${marcus.diagnosisPenalty}, Cap: ${marcus.capApplied})`
    );
    console.log(`Marcus Brain Part: status=${marcusBrain?.status} | Zone cranial_ocular=${marcus.zoneStatuses.cranial_ocular.severity}`);
    console.log(
      `Marcus Matched Condition: ${strainCond.name} | stage=${strainCond.stage} | confidence=${strainCond.confidence} | evidenceUsed=[${strainCond.evidenceUsed.join('; ')}]\n`
    );

    // -------------------------------------------------------------------------
    // (c) ELENA (ID 1): all green -> log soreness 7 on left_knee -> red -> log 0 -> green
    // -------------------------------------------------------------------------
    console.log('--- [TEST (c)] Elena (ID 1) — Nominal -> Left Knee Soreness 7/10 -> Clear 0/10 ---');
    const elenaInitial = mapMirrorToAstronautRecord(await fetchAstronautMirror(1));
    assert.equal(elenaInitial.healthScore, 100);
    assert.equal(formatPartSummary(elenaInitial.bodyParts), 'ALL 16 PARTS GREEN');
    assert.equal(formatZoneSummary(elenaInitial.zoneStatuses), 'ALL 7 ZONES NOMINAL');
    console.log(
      `Step 1 (Initial): Score=${elenaInitial.healthScore} | ${formatPartSummary(elenaInitial.bodyParts)} | ${formatZoneSummary(elenaInitial.zoneStatuses)}`
    );

    // Log soreness 7 on left_knee
    await reportZoneSoreness({
      astronaut: elenaInitial,
      user: DEMO_USER,
      zoneId: 'lower_limbs',
      sorenessLevel: 'critical',
      sorenessScore: 7,
      bodyPartId: 'left_knee',
      note: 'Acute left knee tendon soreness after ARED squats',
      habits: {},
    });

    const elenaSore = mapMirrorToAstronautRecord(await fetchAstronautMirror(1));
    const elenaLeftKneeSore = elenaSore.bodyParts?.find((p) => p.id === 'left_knee');
    assert.equal(elenaLeftKneeSore?.status, 'red');
    assert.equal(elenaSore.zoneStatuses.lower_limbs.severity, 'critical');
    assert.equal(elenaSore.healthScore, 75);
    assert.ok(elenaSore.capApplied?.includes('left_knee'));
    console.log(
      `Step 2 (After left_knee=7/10): Score=${elenaSore.healthScore} (${elenaSore.capApplied}) | ${formatPartSummary(elenaSore.bodyParts)} | ${formatZoneSummary(elenaSore.zoneStatuses)}`
    );
    console.log(`        Left Knee Advice: ${elenaLeftKneeSore?.primaryAdvice}`);

    // Log soreness 0 on left_knee (Clear Soreness)
    await resolveZoneAnomaly({
      astronaut: elenaSore,
      user: DEMO_USER,
      zoneId: 'lower_limbs',
      habits: {},
      resolutionNote: 'Left knee soreness resolved to 0/10',
      actorName: elenaSore.name,
    });

    const elenaCleared = mapMirrorToAstronautRecord(await fetchAstronautMirror(1));
    const elenaLeftKneeCleared = elenaCleared.bodyParts?.find((p) => p.id === 'left_knee');
    assert.equal(elenaLeftKneeCleared?.status, 'green');
    assert.equal(elenaCleared.zoneStatuses.lower_limbs.severity, 'nominal');
    assert.equal(elenaCleared.healthScore, 100);
    assert.equal(elenaCleared.capApplied, null);
    console.log(
      `Step 3 (After left_knee=0/10): Score=${elenaCleared.healthScore} (Cap=${elenaCleared.capApplied}) | ${formatPartSummary(elenaCleared.bodyParts)} | ${formatZoneSummary(elenaCleared.zoneStatuses)}\n`
    );

    // -------------------------------------------------------------------------
    // (d) SIMULATE BUTTONS: Click each 3 times in a row, then Restore Nominal
    // -------------------------------------------------------------------------
    console.log('--- [TEST (d)] Simulate Buttons (3x Consecutive Clicks Each + Restore Nominal) ---');
    const scenarios: Array<'cabin_co2_rise' | 'solar_spike' | 'cardio_strain'> = [
      'cabin_co2_rise',
      'solar_spike',
      'cardio_strain',
    ];

    for (const scenario of scenarios) {
      console.log(`  Scenario: ${scenario}`);
      for (let click = 1; click <= 3; click++) {
        const simRes = await runSimulationScenario(1, scenario);
        assert.equal(simRes.ingestedCount, 84); // 12 timestamps * 7 metrics (all 4 ring + 2 rad + 1 co2)
        const afterSim = mapMirrorToAstronautRecord(await fetchAstronautMirror(1));

        // Ensure loggedInToday remained true across 24h window advances
        assert.equal(
          afterSim.loggedInToday,
          true,
          `Elena loggedInToday must stay true on click ${click} of ${scenario}`
        );

        // Verify expected colors on every click (1, 2, and 3)
        if (scenario === 'cabin_co2_rise') {
          assert.equal(afterSim.zoneStatuses.cranial_ocular.severity, 'caution');
          assert.equal(afterSim.zoneStatuses.cardiopulmonary.severity, 'caution');
          assert.equal(afterSim.zoneStatuses.upper_limbs.severity, 'nominal');
          assert.equal(afterSim.zoneStatuses.lower_limbs.severity, 'nominal');
        } else if (scenario === 'solar_spike') {
          assert.equal(afterSim.zoneStatuses.abdominal_metabolic.severity, 'critical');
          assert.equal(afterSim.zoneStatuses.cranial_ocular.severity, 'critical');
          assert.equal(afterSim.zoneStatuses.cardiopulmonary.severity, 'critical');
        } else if (scenario === 'cardio_strain') {
          assert.equal(afterSim.zoneStatuses.cardiopulmonary.severity, 'critical');
          assert.equal(afterSim.zoneStatuses.cranial_ocular.severity, 'critical');
        }

        console.log(
          `    Click ${click}: Score=${afterSim.healthScore} | loggedInToday=${afterSim.loggedInToday} | Parts=[${formatPartSummary(afterSim.bodyParts)}] | Zones=[${formatZoneSummary(afterSim.zoneStatuses)}]`
        );
      }

      // Click Restore Nominal
      const resetAfter = await runSimulationScenario(1, 'restore_nominal');
      assert.equal(resetAfter.resetDemo, true);
      const restored = mapMirrorToAstronautRecord(await fetchAstronautMirror(1));
      assert.equal(restored.healthScore, 100);
      assert.equal(formatPartSummary(restored.bodyParts), 'ALL 16 PARTS GREEN');
      assert.equal(formatZoneSummary(restored.zoneStatuses), 'ALL 7 ZONES NOMINAL');
      console.log(
        `    Restore Nominal: Score=${restored.healthScore} | Parts=[${formatPartSummary(restored.bodyParts)}] | Zones=[${formatZoneSummary(restored.zoneStatuses)}]`
      );
    }

    // Also verify Checklist, Vitals Streak (localStorage), Symptom Check, ACTIS, and EVA actions
    console.log('\n--- [ACTIONS CHECK] Checklist, Vitals Streak (localStorage), Symptom, ACTIS & EVA ---');
    const liamBefore = mapMirrorToAstronautRecord(await fetchAstronautMirror(4));
    assert.equal(liamBefore.loggedInToday, false);
    const chkRes = await saveChecklistAndTelemetry({
      astronaut: liamBefore,
      user: DEMO_USER,
      habits: { supplements_stack: true, ared_resistance: true },
      mood: 'Focused',
      fatigue: 3,
      stress: 2,
      exerciseMinutes: 65,
      fluidIntakeL: 2.6,
      sorenessNote: 'Completed full morning protocol',
      logReportNote: true,
      submitVitals: true,
      targetTime: '23:59',
    });
    const liamAfter = mapMirrorToAstronautRecord(await fetchAstronautMirror(4));
    const liamLocalVitals = getLocalVitalsTracking(4);
    assert.equal(liamAfter.loggedInToday, true);
    assert.equal(liamAfter.mood, 'Focused');
    assert.equal(liamAfter.telemetry.exerciseMinutes, 65);
    assert.equal(liamAfter.telemetry.fluidIntakeL, 2.6);
    assert.ok(chkRes && liamLocalVitals.streak >= 1);
    console.log(
      `  Checklist + Vitals Streak (Liam ID 4): loggedInToday=${liamBefore.loggedInToday}->${liamAfter.loggedInToday}, mood=${liamAfter.mood}, streak=${liamLocalVitals.streak}d, points=${liamLocalVitals.points}`
    );

    const evaRes = await submitEvaLog({
      astronautId: 1,
      startTimeIso: new Date(Date.now() - 4 * 3600 * 1000).toISOString(),
      endTimeIso: new Date().toISOString(),
    });
    const symMatches = await submitSymptomCheck({
      astronautId: 1,
      symptomKey: 'joint_bends_pain',
      severity: 7,
      bodyPartId: 'right_shoulder',
    });
    assert.ok(
      symMatches.some((m) => m.conditionId === 'decompression_sickness'),
      'EVA + joint_bends_pain on Elena must match decompression_sickness'
    );
    const actisRes = await submitActisResult({
      astronautId: 5,
      dDimerNgMl: 210,
    });
    assert.ok(
      !actisRes.matchedConditions.some((m) => m.conditionId === 'venous_thromboembolism'),
      'Normal ACTIS D-dimer (210 ng/mL < 500) on Kenji must rule out VTE'
    );
    console.log(
      `  EVA + Symptom Check (Elena ID 1): matched ${symMatches.map((m) => m.conditionId).join(', ')} (EVA end=${evaRes.end_time})`
    );
    console.log(
      `  ACTIS D-dimer (Kenji ID 5, 210 ng/mL): remaining conditions=[${actisRes.matchedConditions.map((m) => m.conditionId).join(', ')}] (VTE ruled out)`
    );

    // Reset database back to clean today seed after action tests
    await postResetDemo();

    // -------------------------------------------------------------------------
    // (e) BACKEND DOWN & RECOVERY
    // -------------------------------------------------------------------------
    console.log('\n--- [TEST (e)] Backend Down Banner & Automatic Recovery ---');
    assert.equal(getBackendConnectionState().status, 'connected');

    // Stop the backend
    backendProc.kill();
    backendProc = null;
    await sleep(400);

    let caughtDownError = false;
    try {
      await fetchAstronautMirror(1);
    } catch {
      caughtDownError = true;
    }
    assert.equal(caughtDownError, true);
    const downState = getBackendConnectionState();
    assert.equal(downState.status, 'unreachable');
    assert.ok(downState.message && downState.message.includes('Backend unreachable'));
    console.log(
      `  1. Backend Stopped -> Connection State: status='${downState.status}', message='${downState.message}'`
    );

    // Restart the backend
    backendProc = startBackendProcess();
    await waitForBackendReady();

    const recoveredMirror = await fetchAstronautMirror(1);
    const upState = getBackendConnectionState();
    assert.equal(upState.status, 'connected');
    assert.equal(upState.message, null);
    assert.equal(recoveredMirror.status.astronaut.name, 'Cmdr. Elena Vance');
    console.log(
      `  2. Backend Restarted -> Connection State: status='${upState.status}', message=${upState.message}, astronaut='${recoveredMirror.status.astronaut.name}'\n`
    );

    console.log('================================================================================');
    console.log(' ALL CHECKPOINT (c) LIVE BACKEND TESTS (a, b, c, d, e) PASSED!');
    console.log('================================================================================');
  } finally {
    if (backendProc) {
      backendProc.kill();
    }
  }
}

runLiveVerification().catch((err) => {
  console.error('LIVE VERIFICATION FAILED:', err);
  process.exit(1);
});
