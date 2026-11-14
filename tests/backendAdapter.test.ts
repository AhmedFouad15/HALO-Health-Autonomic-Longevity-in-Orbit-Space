import assert from 'node:assert/strict';
import {
  BODY_PART_TO_ZONE,
  createPoller,
  mapBackendColorToSeverity,
  mapBackendReportToRecord,
  mapBackendVitalsToTelemetry,
  mapChecklistRowToRecord,
  mapIdToNumber,
  mapIdToString,
  mapMirrorToAstronautRecord,
  mapMoodToNumber,
  mapNumberToMood,
  mapSeverityToBackendColor,
  mapSorenessLevelToSeverity,
  mapSorenessSeverityToLevel,
  mergeBodyPartsIntoZones,
  parseZoneFromReportMessage,
  ZONE_TO_BODY_PARTS,
} from '../src/services/backendAdapter';
import {
  BackendApiError,
  getBackendConnectionState,
  RawAstronautMirrorPayload,
  RawBodyPartPayload,
  requestBackend,
} from '../src/services/backendApi';
import { AstronautMood, BackendBodyPartId } from '../src/types/halo';

console.log('================================================================================');
console.log(' HALO FRONTEND ADAPTER & API CLIENT TEST SUITE (tests/backendAdapter.test.ts)');
console.log('================================================================================\n');

async function runAdapterTests() {
  // ---------------------------------------------------------------------------
  // 1. Bidirectional Status Color & Soreness Mappings
  // ---------------------------------------------------------------------------
  assert.equal(mapBackendColorToSeverity('green'), 'nominal');
  assert.equal(mapBackendColorToSeverity('yellow'), 'caution');
  assert.equal(mapBackendColorToSeverity('red'), 'critical');

  assert.equal(mapSeverityToBackendColor('nominal'), 'green');
  assert.equal(mapSeverityToBackendColor('caution'), 'yellow');
  assert.equal(mapSeverityToBackendColor('critical'), 'red');

  // Round-trip colors
  for (const color of ['green', 'yellow', 'red'] as const) {
    assert.equal(mapSeverityToBackendColor(mapBackendColorToSeverity(color)), color);
  }

  // Soreness level <-> severity
  assert.equal(mapSorenessSeverityToLevel('nominal'), 0);
  assert.equal(mapSorenessSeverityToLevel('caution'), 5);
  assert.equal(mapSorenessSeverityToLevel('critical'), 8);
  assert.equal(mapSorenessLevelToSeverity(0), 'nominal');
  assert.equal(mapSorenessLevelToSeverity(5), 'caution');
  assert.equal(mapSorenessLevelToSeverity(8), 'critical');
  console.log('  PASS [01/08]: Bidirectional status colors (green/yellow/red <-> nominal/caution/critical) & soreness levels verified.');

  // ---------------------------------------------------------------------------
  // 2. Mood Word -> Number -> Word Round-Trip for All 5 Moods
  // ---------------------------------------------------------------------------
  const allMoods: AstronautMood[] = [
    'Focused',
    'Calm',
    'Recovering',
    'Fatigued',
    'Elevated Strain',
  ];

  for (const moodWord of allMoods) {
    const num = mapMoodToNumber(moodWord);
    assert.ok(Number.isInteger(num) && num >= 1 && num <= 10, `Mood number ${num} out of 1-10 range`);
    const roundTripped = mapNumberToMood(num);
    assert.equal(
      roundTripped,
      moodWord,
      `Mood round-trip failed for '${moodWord}': ${moodWord} -> ${num} -> ${roundTripped}`
    );
  }
  assert.equal(mapNumberToMood(null), 'Calm');
  assert.equal(mapNumberToMood(undefined), 'Calm');
  console.log(
    `  PASS [02/08]: Mood round-trip (word -> number -> word) verified for all 5 moods: ${allMoods
      .map((m) => `${m}->${mapMoodToNumber(m)}->${mapNumberToMood(mapMoodToNumber(m))}`)
      .join(', ')}`
  );

  // ---------------------------------------------------------------------------
  // 3. Numeric IDs <-> String IDs & 16 Body Parts -> 7 Zones Completeness
  // ---------------------------------------------------------------------------
  for (let id = 1; id <= 8; id++) {
    const str = mapIdToString(id);
    assert.equal(str, String(id));
    assert.equal(mapIdToNumber(str), id);
  }
  assert.equal(mapIdToNumber('ast-elena-vance'), 1);

  const all16Parts: BackendBodyPartId[] = [
    'head',
    'brain',
    'eyes',
    'neck',
    'heart',
    'lungs',
    'chest',
    'abdomen',
    'spine',
    'lower_back',
    'pelvis',
    'left_shoulder',
    'right_shoulder',
    'left_knee',
    'right_knee',
    'legs',
  ];
  const coveredInZones = Object.values(ZONE_TO_BODY_PARTS).flat();
  assert.equal(coveredInZones.length, 16, 'Expected all 16 body parts across the 7 zones');
  for (const partId of all16Parts) {
    assert.ok(coveredInZones.includes(partId), `Missing ${partId} in ZONE_TO_BODY_PARTS`);
    assert.ok(BODY_PART_TO_ZONE[partId], `Missing ${partId} in BODY_PART_TO_ZONE`);
  }
  console.log('  PASS [03/08]: Numeric <-> String IDs and all 16 body parts -> 7 anatomical zones mapping verified.');

  // ---------------------------------------------------------------------------
  // 4. Zone Merge: 1 Red + 2 Green Parts -> Critical, Reasons & Conditions Merged
  // ---------------------------------------------------------------------------
  const sampleParts: RawBodyPartPayload[] = [
    {
      id: 'head',
      label: 'Head & Cranium',
      status: 'green',
      reasons: [],
      primaryAdvice: 'Head nominal.',
      conditions: [],
    },
    {
      id: 'brain',
      label: 'Brain & CNS',
      status: 'red',
      reasons: ['Critical: daily_radiation_dose_rate is 2.62 mSv/day'],
      primaryAdvice: 'Relocate to shielded storm shelter immediately.',
      conditions: [
        {
          conditionId: 'cabin_co2_hypercapnia',
          name: 'Cabin CO2 Elevation',
          severity: 'yellow',
          stage: 'elevated_cabin_co2',
          confidence: 'medium',
          evidenceLevel: 'unsourced_pasted_document',
          evidenceUsed: ['cabin_co2 = 4.35 mmHg'],
          evidenceMissing: [],
          guidanceSteps: ['Verify CDRA scrubber.'],
        },
        {
          conditionId: 'acute_radiation_spe',
          name: 'Acute Radiation / Solar Particle Event',
          severity: 'red',
          stage: 'storm_shelter_advisory',
          confidence: 'high',
          evidenceLevel: 'general_nasa_hazard_page',
          evidenceUsed: ['daily_radiation_dose_rate = 2.62 mSv/day'],
          evidenceMissing: [],
          guidanceSteps: ['Move to polyethylene storm shelter.', 'Monitor dosimetry.'],
        },
      ],
    },
    {
      id: 'eyes',
      label: 'Eyes & Optic Nerve',
      status: 'green',
      reasons: [],
      primaryAdvice: 'Eyes nominal.',
      conditions: [],
    },
  ];

  const mergedZones = mergeBodyPartsIntoZones(sampleParts);
  assert.equal(
    mergedZones.cranial_ocular.severity,
    'critical',
    'Expected zone with 1 red and 2 green parts to be critical'
  );
  assert.ok(
    mergedZones.cranial_ocular.reason.includes('daily_radiation_dose_rate'),
    'Expected merged zone reason to include red part reason'
  );
  assert.equal(
    mergedZones.cranial_ocular.conditions?.length,
    2,
    'Expected 2 merged conditions on cranial_ocular'
  );
  assert.equal(
    mergedZones.cranial_ocular.conditions?.[0].conditionId,
    'acute_radiation_spe',
    'Expected red/high condition to rank before yellow/medium condition'
  );
  assert.ok(
    mergedZones.cranial_ocular.primaryAdvice?.includes('Move to polyethylene storm shelter.'),
    'Expected highest-ranked condition guidance as primaryAdvice'
  );
  assert.equal(mergedZones.lower_limbs.severity, 'nominal');
  console.log('  PASS [04/08]: Zone merge verified (1 red + 2 green parts -> critical, reasons & ranked conditions merged).');

  // ---------------------------------------------------------------------------
  // 5. Report Parser & Honest Category Mapping (Never Crashes on Unknown Zone)
  // ---------------------------------------------------------------------------
  assert.equal(parseZoneFromReportMessage('Completely generic log message with no body part'), 'all');
  assert.equal(parseZoneFromReportMessage(''), 'all');
  assert.equal(parseZoneFromReportMessage(null), 'all');
  assert.equal(parseZoneFromReportMessage(undefined), 'all');
  assert.equal(parseZoneFromReportMessage(12345), 'all');
  assert.equal(parseZoneFromReportMessage('[RED] Heart & Cardiovascular System (heart): HR high'), 'cardiopulmonary');
  assert.equal(parseZoneFromReportMessage('Manual soreness logged on left_shoulder (6/10)'), 'upper_limbs');
  assert.equal(parseZoneFromReportMessage('ACTIS D-dimer elevated in legs'), 'lower_limbs');

  // Check report types & categories
  const activeProbRec = mapBackendReportToRecord(
    {
      id: 10,
      astronaut_id: 5,
      timestamp: '2026-11-13T20:00:00Z',
      type: 'problem_active',
      message: '[RED] Heart & Cardiovascular System (heart): Critical resting_heart_rate',
    },
    'Cmdr. Kenji Takahashi'
  );
  assert.equal(activeProbRec.category, 'anomaly_detected');
  assert.equal(activeProbRec.status, 'open');
  assert.equal(activeProbRec.zoneId, 'cardiopulmonary');

  const resolvedProbRec = mapBackendReportToRecord(
    {
      id: 11,
      astronaut_id: 1,
      timestamp: '2026-11-13T21:00:00Z',
      type: 'problem_resolved',
      message: '[RESOLVED] Left Knee (left_knee) is back to GREEN.',
    },
    'Cmdr. Elena Vance'
  );
  assert.equal(resolvedProbRec.category, 'anomaly_resolved');
  assert.equal(resolvedProbRec.status, 'resolved');
  assert.equal(resolvedProbRec.zoneId, 'lower_limbs');

  const symptomActisRec = mapBackendReportToRecord(
    {
      id: 12,
      astronaut_id: 5,
      timestamp: '2026-11-13T20:00:00Z',
      type: 'note',
      message: 'Logged symptoms dizzy (7/10), chest tightness (7/10), and ACTIS D-dimer test of 820 ng/mL.',
    },
    'Cmdr. Kenji Takahashi'
  );
  assert.notEqual(
    symptomActisRec.category,
    'soreness_report',
    'Symptom & ACTIS logs must NOT be labeled soreness_report'
  );
  assert.equal(symptomActisRec.category, 'anomaly_detected');
  assert.equal(
    symptomActisRec.title,
    'Logged symptoms dizzy (7/10), chest tightness (7/10), and ACTIS D-dimer test of 820 ng/mL.'
  );

  const evaRec = mapBackendReportToRecord(
    {
      id: 13,
      astronaut_id: 6,
      timestamp: '2026-11-13T12:00:00Z',
      type: 'note',
      message: 'Eng. Sofia Al-Mansoor logged EVA event (2026-11-13T06:00:00Z to 2026-11-13T12:00:00Z).',
    },
    'Eng. Sofia Al-Mansoor'
  );
  assert.notEqual(evaRec.category, 'soreness_report', 'EVA logs must NOT be labeled soreness_report');
  assert.equal(evaRec.category, 'checklist_update');
  assert.equal(
    evaRec.title,
    'Eng. Sofia Al-Mansoor logged EVA event (2026-11-13T06:00:00Z to 2026-11-13T12:00:00Z).'
  );

  const directiveRec = mapBackendReportToRecord(
    {
      id: 14,
      astronaut_id: 5,
      timestamp: '2026-11-13T22:00:00Z',
      type: 'note',
      message: 'Earth directive: (lower_limbs) Schedule Ultrasound — Perform venous scan immediately.',
    },
    'Cmdr. Kenji Takahashi'
  );
  assert.equal(directiveRec.category, 'command_directive');
  assert.equal(directiveRec.status, 'open');
  assert.equal(directiveRec.zoneId, 'lower_limbs');
  console.log('  PASS [05/08]: Report parser (defaults to "all" without crashing) & honest report categories verified.');

  // ---------------------------------------------------------------------------
  // 6. Null Today-Checklist (Liam, ID 4) & Honest Telemetry (Cabin O2 = null)
  // ---------------------------------------------------------------------------
  const liamMirrorMock: RawAstronautMirrorPayload = {
    status: {
      astronaut: {
        id: 4,
        name: 'Pilot Liam O’Connor',
        ringId: 'OURA-GEN4-104',
        spacecraftId: 1,
        spacecraftName: 'Artemis IV Lunar Gateway',
      },
      mission: {
        missionStartDate: '2026-06-15',
        missionDay: 152,
        elapsedTime: '151d 14h 00m',
        currentUtcDate: '2026-11-13T22:00:00Z',
      },
      vitals: {
        resting_heart_rate: { value: 65.4, unit: 'bpm', color: 'green', reason: null },
        hrv: { value: 62.1, unit: 'ms', color: 'green', reason: null },
        spo2: { value: 98.1, unit: '%', color: 'green', reason: null },
        body_temperature: { value: 36.85, unit: '°C', color: 'green', reason: null },
        sleep_duration: { value: 7.57, unit: 'hours', color: 'green', reason: null },
        deep_sleep_pct: { value: 17.5, unit: '%', color: 'green', reason: null },
        rem_sleep_pct: { value: 22.9, unit: '%', color: 'green', reason: null },
        sleep_efficiency: { value: 87.3, unit: '%', color: 'green', reason: null },
        daily_radiation_dose_rate: { value: 0.46, unit: 'mSv/day', color: 'green', reason: null },
        cumulative_radiation_dose: { value: 76.68, unit: 'mSv', color: 'green', reason: null },
        cabin_co2: { value: 2.67, unit: 'mmHg', color: 'green', reason: null },
        d_dimer: { value: null, unit: 'ng/mL', color: 'missing', reason: 'No ACTIS test' },
      },
      healthScore: {
        score: 100,
        uncappedScore: 100,
        confidence: 0.77,
        diagnosisPenalty: 0,
        capApplied: null,
      },
      checklistDoneToday: false,
      todayChecklist: null,
      activeAlertsCount: 0,
    },
    bodyParts: all16Parts.map((id) => ({
      id,
      label: id,
      status: 'green',
      reasons: [],
      primaryAdvice: 'Nominal',
      conditions: [],
    })),
    reports: [],
    checklistProgress: {
      completedToday: false,
      todayEntry: null,
      last7DaysCount: 6,
      recentEntries: [
        {
          date: '2026-11-12',
          mood: 8,
          fatigue: 2,
          stress: 2,
          exercise_minutes: 70,
          fluid_intake_l: 2.5,
        },
      ],
    },
  };

  const liamRecord = mapMirrorToAstronautRecord(liamMirrorMock);
  assert.equal(liamRecord.id, '4');
  assert.equal(liamRecord.loggedInToday, false);
  assert.equal(liamRecord.healthScore, 100);
  assert.equal(liamRecord.mood, 'Calm');
  assert.equal(liamRecord.telemetry.cabinO2Pct, null, 'Cabin O2 must be null (N/A), never fed from SpO2');
  assert.equal(liamRecord.telemetry.spo2Pct, 98.1, 'SpO2 must be preserved in its own field');
  assert.equal(liamRecord.telemetry.sleepScore, 87.3);
  assert.equal(liamRecord.telemetry.aredLoadPct, 0, 'With null todayChecklist, exercise goal pct is 0');
  assert.equal(mapChecklistRowToRecord('4', liamMirrorMock.status.todayChecklist), null);
  console.log('  PASS [06/08]: Null today-checklist (Liam ID 4) & honest telemetry fields (cabinO2Pct = null, spo2Pct = 98.1%) verified.');

  // ---------------------------------------------------------------------------
  // 7. Fetch Client Unwrapping, Error Handling & Backend-Down State
  // ---------------------------------------------------------------------------
  const mockSuccessFetch = (async () =>
    new Response(JSON.stringify({ ok: true, data: { hello: 'orbit' } }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;

  const unwrapped = await requestBackend<{ hello: string }>('/api/test', {}, mockSuccessFetch);
  assert.equal(unwrapped.hello, 'orbit');
  assert.equal(getBackendConnectionState().status, 'connected');

  const mockLogicalErrorFetch = (async () =>
    new Response(JSON.stringify({ ok: false, error: 'Invalid metric name' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    })) as unknown as typeof fetch;

  await assert.rejects(
    () => requestBackend('/api/ingest', { method: 'POST' }, mockLogicalErrorFetch),
    (err: unknown) => {
      assert.ok(err instanceof BackendApiError);
      assert.equal(err.message, 'Invalid metric name');
      assert.equal(err.isBackendUnreachable, false);
      return true;
    }
  );

  const mockNetworkDownFetch = (async () => {
    throw new Error('fetch failed: ECONNREFUSED');
  }) as unknown as typeof fetch;

  await assert.rejects(
    () => requestBackend('/api/fleet', {}, mockNetworkDownFetch),
    (err: unknown) => {
      assert.ok(err instanceof BackendApiError);
      assert.equal(err.isBackendUnreachable, true);
      assert.ok(err.message.includes('Backend unreachable'));
      return true;
    }
  );
  assert.equal(getBackendConnectionState().status, 'unreachable');
  console.log('  PASS [07/08]: Fetch client { ok, data } unwrapping, { ok: false } error, and backend-unreachable state verified.');

  // ---------------------------------------------------------------------------
  // 8. Poller Execution & Clean Stop on Unmount
  // ---------------------------------------------------------------------------
  let pollCount = 0;
  const stopPoller = createPoller(async () => {
    pollCount++;
  }, 40);

  await new Promise((r) => setTimeout(r, 110));
  stopPoller();
  const countAfterStop = pollCount;
  assert.ok(countAfterStop >= 2, `Expected poller to run at least twice, ran ${countAfterStop}`);
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(pollCount, countAfterStop, 'Poller must stop firing after stop() is called');
  console.log('  PASS [08/08]: Polling helper refreshes on interval and stops cleanly when unmounted.');

  console.log('\nAll 8/8 Frontend Adapter & API Client test groups passed!');
}

runAdapterTests().catch((err) => {
  console.error('Frontend Adapter Test Suite Failed:', err);
  process.exit(1);
});
