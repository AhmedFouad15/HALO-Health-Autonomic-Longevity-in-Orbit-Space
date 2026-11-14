const { db, initDatabase } = require('./db');

// ============================================================================
// 1. DETERMINISTIC RANDOM NUMBER GENERATOR (FIXED SEED)
// ============================================================================
// Uses the Mulberry32 algorithm with a fixed seed so running `node database/seed.js`
// always produces the exact same realistic dataset for demos and tests.

function createSeededRandom(seed = 20261113) {
  let state = seed >>> 0;
  return function nextRandom() {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let rand = createSeededRandom(20261113);

function randBetween(min, max) {
  return min + rand() * (max - min);
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function round(val, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

// ============================================================================
// 2. SPACECRAFT & 8 ASTRONAUT PROFILES
// ============================================================================

const SPACECRAFT_DATA = [
  { id: 1, name: 'Artemis IV Lunar Gateway', mission_start_date: '2026-06-15' },
  { id: 2, name: 'Orion Deep Space Transit', mission_start_date: '2026-08-01' },
];

const ASTRONAUT_PROFILES = [
  // Spacecraft 1: Artemis IV Lunar Gateway (Normal Cabin CO2 ~ 2.6 mmHg)
  {
    id: 1,
    name: 'Cmdr. Elena Vance',
    spacecraft_id: 1,
    ring_id: 'OURA-GEN4-101',
    story: 'Healthy (Blueprint Optimal)',
    loggedInToday: true,
    baseHr: 58,
    baseHrv: 78,
    baseSpo2: 98.5,
    baseTemp: 36.7,
    baseSleep: 7.9,
    baseDeep: 20,
    baseRem: 23,
    baseEff: 92,
    baseRadDaily: 0.42,
    initialCumRad: 68.0,
  },
  {
    id: 2,
    name: 'Dr. Marcus Chen',
    spacecraft_id: 1,
    ring_id: 'OURA-GEN4-102',
    story: 'Sleep-Deprived (Last 7 Days + burned_out symptom)',
    loggedInToday: true,
    baseHr: 64,
    baseHrv: 66,
    baseSpo2: 98.0,
    baseTemp: 36.8,
    baseSleep: 7.5,
    baseDeep: 18,
    baseRem: 21,
    baseEff: 89,
    baseRadDaily: 0.45,
    initialCumRad: 72.0,
  },
  {
    id: 3,
    name: 'Spec. Aria Rostova',
    spacecraft_id: 1,
    ring_id: 'OURA-GEN4-103',
    story: 'Radiation Spike (Last 2 Days > 2.0 mSv/day)',
    loggedInToday: true,
    baseHr: 61,
    baseHrv: 71,
    baseSpo2: 98.2,
    baseTemp: 36.8,
    baseSleep: 7.6,
    baseDeep: 19,
    baseRem: 22,
    baseEff: 90,
    baseRadDaily: 0.48,
    initialCumRad: 85.0,
  },
  {
    id: 4,
    name: 'Pilot Liam O’Connor',
    spacecraft_id: 1,
    ring_id: 'OURA-GEN4-104',
    story: 'Healthy (Natural Baseline A — No conditions)',
    loggedInToday: false, // Has NOT logged in today
    baseHr: 66,
    baseHrv: 62,
    baseSpo2: 97.8,
    baseTemp: 36.9,
    baseSleep: 7.4,
    baseDeep: 17.5,
    baseRem: 21.5,
    baseEff: 88,
    baseRadDaily: 0.44,
    initialCumRad: 64.0,
  },

  // Spacecraft 2: Orion Deep Space Transit (Cabin CO2 rises > 4.0 mmHg in last 2 days)
  {
    id: 5,
    name: 'Cmdr. Kenji Takahashi',
    spacecraft_id: 2,
    ring_id: 'OURA-GEN4-201',
    story: 'Heart Problem + Low Fluid (1.2 L) + ACTIS D-Dimer 820 ng/mL (Possible VTE & Hypoxia)',
    loggedInToday: true,
    baseHr: 65,
    baseHrv: 64,
    baseSpo2: 98.0,
    baseTemp: 36.8,
    baseSleep: 7.5,
    baseDeep: 18,
    baseRem: 21,
    baseEff: 88,
    baseRadDaily: 0.55,
    initialCumRad: 95.0,
  },
  {
    id: 6,
    name: 'Eng. Sofia Al-Mansoor',
    spacecraft_id: 2,
    ring_id: 'OURA-GEN4-202',
    story: 'Healthy Baseline + EVA 10h Ago with joint_pain (Decompression Sickness)',
    loggedInToday: true,
    baseHr: 55,
    baseHrv: 84,
    baseSpo2: 98.8,
    baseTemp: 36.6,
    baseSleep: 8.1,
    baseDeep: 21,
    baseRem: 23.5,
    baseEff: 93,
    baseRadDaily: 0.52,
    initialCumRad: 88.0,
  },
  {
    id: 7,
    name: 'Dr. Mateo Silva',
    spacecraft_id: 2,
    ring_id: 'OURA-GEN4-203',
    story: 'Healthy Baseline + Low Exercise (< 45 min for 3 days -> Deconditioning)',
    loggedInToday: true,
    baseHr: 69,
    baseHrv: 58,
    baseSpo2: 97.5,
    baseTemp: 37.0,
    baseSleep: 7.3,
    baseDeep: 17,
    baseRem: 20.8,
    baseEff: 87,
    baseRadDaily: 0.54,
    initialCumRad: 91.0,
  },
  {
    id: 8,
    name: 'Spec. Chloe Dubois',
    spacecraft_id: 2,
    ring_id: 'OURA-GEN4-204',
    story: 'Healthy Baseline (Spacecraft 2 Cabin CO2 Exposure)',
    loggedInToday: false, // Has NOT logged in today
    baseHr: 60,
    baseHrv: 74,
    baseSpo2: 98.4,
    baseTemp: 36.7,
    baseSleep: 7.7,
    baseDeep: 19.2,
    baseRem: 22.4,
    baseEff: 91,
    baseRadDaily: 0.51,
    initialCumRad: 82.0,
  },
];

// ============================================================================
// 3. SEED FUNCTION (WIPES OLD DATA & POPULATES 30 DAYS OF TELEMETRY)
// ============================================================================

function seedDatabase() {
  // Reset deterministic RNG so every call to seedDatabase() produces identical numbers
  rand = createSeededRandom(20261113);
  initDatabase(db);

  // Anchor "today" to the current UTC date at 00:00:00Z
  const now = new Date();
  const todayUtcMidnight = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0)
  );
  // Latest ring reading timestamp on "today" is 22:00:00Z
  const latestTodayRingMs = todayUtcMidnight.getTime() + 22 * 3600000;

  const insertSpacecraft = db.prepare(
    `INSERT INTO spacecraft (id, name, mission_start_date) VALUES (?, ?, ?)`
  );
  const insertAstronaut = db.prepare(
    `INSERT INTO astronauts (id, name, spacecraft_id, ring_id) VALUES (?, ?, ?, ?)`
  );
  const insertReading = db.prepare(
    `INSERT INTO ring_readings (astronaut_id, timestamp, metric, value, source) VALUES (?, ?, ?, ?, ?)`
  );
  const insertSleep = db.prepare(
    `INSERT INTO sleep_sessions (astronaut_id, date, duration_hours, deep_sleep_pct, rem_sleep_pct, sleep_efficiency) VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertChecklist = db.prepare(
    `INSERT INTO daily_checklists (astronaut_id, date, mood, fatigue, stress, exercise_minutes, fluid_intake_l)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertBodyReport = db.prepare(
    `INSERT INTO body_part_reports (astronaut_id, body_part_id, soreness_level, note, timestamp) VALUES (?, ?, ?, ?, ?)`
  );
  const insertSymptom = db.prepare(
    `INSERT INTO symptom_logs (astronaut_id, timestamp, symptom_key, severity, body_part_id) VALUES (?, ?, ?, ?, ?)`
  );
  const insertEva = db.prepare(
    `INSERT INTO eva_events (astronaut_id, start_time, end_time) VALUES (?, ?, ?)`
  );
  const insertActis = db.prepare(
    `INSERT INTO actis_tests (astronaut_id, timestamp, d_dimer_ng_ml) VALUES (?, ?, ?)`
  );
  const insertReportLog = db.prepare(
    `INSERT INTO report_log (astronaut_id, timestamp, type, message) VALUES (?, ?, ?, ?)`
  );

  const runTransaction = db.transaction(() => {
    // 1. Wipe old data in reverse dependency order
    db.exec(`
      DELETE FROM actis_tests;
      DELETE FROM eva_events;
      DELETE FROM symptom_logs;
      DELETE FROM report_log;
      DELETE FROM health_scores;
      DELETE FROM alerts;
      DELETE FROM body_part_reports;
      DELETE FROM daily_checklists;
      DELETE FROM sleep_sessions;
      DELETE FROM ring_readings;
      DELETE FROM astronauts;
      DELETE FROM spacecraft;
      DELETE FROM sqlite_sequence;
    `);

    // 2. Insert Spacecraft
    for (const sc of SPACECRAFT_DATA) {
      insertSpacecraft.run(sc.id, sc.name, sc.mission_start_date);
    }

    // 3. Insert Astronauts & Generate 30 Days of History
    for (const astro of ASTRONAUT_PROFILES) {
      insertAstronaut.run(astro.id, astro.name, astro.spacecraft_id, astro.ring_id);

      let runningCumRad = astro.initialCumRad;

      for (let dayIndex = 0; dayIndex < 30; dayIndex++) {
        const daysAgo = 29 - dayIndex; // 29 down to 0 (0 = today)
        const dayDate = new Date(todayUtcMidnight.getTime() - daysAgo * 86400000);
        const dateStr = dayDate.toISOString().slice(0, 10);

        const isSleepDeprivedWindow = astro.id === 2 && daysAgo < 7;
        const isRadiationSpikeWindow = astro.id === 3 && daysAgo < 2;
        const isHeartDriftWindow = astro.id === 5 && daysAgo < 10;
        const heartDriftProgress = isHeartDriftWindow ? (10 - daysAgo) / 10 : 0;

        // --- A. Nightly Sleep Session ---
        let sleepHours = astro.baseSleep + randBetween(-0.45, 0.45);
        let deepPct = astro.baseDeep + randBetween(-2.2, 2.2);
        let remPct = astro.baseRem + randBetween(-2.0, 2.0);
        let sleepEff = astro.baseEff + randBetween(-3.0, 2.5);

        if (isSleepDeprivedWindow) {
          sleepHours = daysAgo < 3 ? randBetween(5.0, 5.2) : randBetween(5.1, 5.9);
          deepPct = randBetween(10.2, 13.5);
          remPct = randBetween(13.2, 17.5);
          sleepEff = randBetween(76.0, 82.5);
        }

        insertSleep.run(
          astro.id,
          dateStr,
          round(clamp(sleepHours, 4.5, 9.5), 2),
          round(clamp(deepPct, 8, 30), 1),
          round(clamp(remPct, 10, 30), 1),
          round(clamp(sleepEff, 65, 99), 1)
        );

        // --- B. Daily Radiation & Cabin CO2 Readings (at 12:00 UTC) ---
        let dailyRad = astro.baseRadDaily + randBetween(-0.07, 0.08);
        if (isRadiationSpikeWindow) {
          dailyRad = daysAgo === 1 ? randBetween(2.15, 2.35) : randBetween(2.45, 2.75);
        }
        dailyRad = round(clamp(dailyRad, 0.2, 5.0), 2);
        runningCumRad = round(runningCumRad + dailyRad, 2);

        const sensorTimestamp = new Date(dayDate.getTime() + 12 * 3600000).toISOString();
        insertReading.run(
          astro.id,
          sensorTimestamp,
          'daily_radiation_dose_rate',
          dailyRad,
          'spacecraft_sensor'
        );
        insertReading.run(
          astro.id,
          sensorTimestamp,
          'cumulative_radiation_dose',
          runningCumRad,
          'spacecraft_sensor'
        );

        // Cabin CO2 (source: 'habitat_sensor'):
        // Spacecraft 1 stays normal (~2.5-2.8 mmHg).
        // Spacecraft 2 rises above 4.0 mmHg over the last 2 days (daysAgo < 2).
        let cabinCo2 = 2.6 + randBetween(-0.15, 0.15);
        if (astro.spacecraft_id === 2 && daysAgo < 2) {
          cabinCo2 = daysAgo === 1 ? 4.18 : 4.35;
        }
        insertReading.run(
          astro.id,
          sensorTimestamp,
          'cabin_co2',
          round(cabinCo2, 2),
          'habitat_sensor'
        );

        // --- C. Ring Readings Every 2 Hours (12 timestamps per day) ---
        for (let hour = 0; hour < 24; hour += 2) {
          const readingTime = new Date(dayDate.getTime() + hour * 3600000).toISOString();
          const circadianWave = Math.sin(((hour - 6) / 24) * 2 * Math.PI);

          let hr = astro.baseHr + circadianWave * 3.5 + randBetween(-2.8, 2.8);
          let hrv = astro.baseHrv - circadianWave * 4.0 + randBetween(-4.5, 4.5);
          let spo2 = astro.baseSpo2 + randBetween(-0.7, 0.6);
          let temp = astro.baseTemp + circadianWave * 0.15 + randBetween(-0.12, 0.12);

          if (isSleepDeprivedWindow) {
            hr += randBetween(4, 8);
            hrv = randBetween(31, 41);
          }

          if (isHeartDriftWindow) {
            hr = astro.baseHr + heartDriftProgress * 41 + randBetween(-2.0, 2.5);
            spo2 = astro.baseSpo2 - heartDriftProgress * 6.8 + randBetween(-0.5, 0.4);
            hrv -= heartDriftProgress * 22;
          }

          if (isRadiationSpikeWindow) {
            hr += randBetween(3, 6);
            temp += randBetween(0.2, 0.4);
          }

          insertReading.run(astro.id, readingTime, 'resting_heart_rate', round(hr, 1), 'ring');
          insertReading.run(astro.id, readingTime, 'hrv', round(clamp(hrv, 18, 115), 1), 'ring');
          insertReading.run(astro.id, readingTime, 'spo2', round(clamp(spo2, 88, 100), 1), 'ring');
          insertReading.run(
            astro.id,
            readingTime,
            'body_temperature',
            round(clamp(temp, 36.0, 38.5), 2),
            'ring'
          );
        }

        // --- D. Daily Manual Checklists (Mood, Fatigue, Stress, Exercise, Fluid) ---
        const isToday = daysAgo === 0;
        const isLast3Days = daysAgo < 3;
        // Never skip the last 3 days for astronauts who log in so 3-day fluid/exercise rules are deterministic
        const shouldInsertChecklist = isToday
          ? astro.loggedInToday
          : isLast3Days
            ? true
            : rand() > 0.12;

        if (shouldInsertChecklist) {
          let mood = Math.round(randBetween(7, 9.4));
          let fatigue = Math.round(randBetween(1.6, 3.8));
          let stress = Math.round(randBetween(1.6, 3.8));
          let exerciseMinutes = Math.round(randBetween(65, 90));
          let fluidIntakeL = round(randBetween(2.2, 2.8), 2);

          if (isSleepDeprivedWindow) {
            mood = Math.round(randBetween(4.2, 5.8));
            fatigue = Math.round(randBetween(7.2, 8.8));
            stress = Math.round(randBetween(6.5, 8.2));
          } else if (isRadiationSpikeWindow) {
            mood = Math.round(randBetween(5.0, 6.5));
            fatigue = Math.round(randBetween(5.0, 6.5));
            stress = Math.round(randBetween(7.0, 8.5));
          } else if (isHeartDriftWindow && daysAgo < 4) {
            mood = Math.round(randBetween(4.5, 6.2));
            fatigue = Math.round(randBetween(6.8, 8.4));
            stress = Math.round(randBetween(6.0, 7.8));
          }

          // Specific requirement: Kenji (id = 5) has fluid_intake_l = 1.2 for the last 3 days
          if (astro.id === 5 && isLast3Days) {
            fluidIntakeL = 1.2;
          }

          // Specific requirement: One healthy astronaut (Dr. Mateo Silva, id = 7) has exercise_minutes < 45 for 3 days
          if (astro.id === 7 && isLast3Days) {
            exerciseMinutes = 30;
          }

          mood = clamp(mood, 1, 10);
          fatigue = clamp(fatigue, 1, 10);
          stress = clamp(stress, 1, 10);

          insertChecklist.run(
            astro.id,
            dateStr,
            mood,
            fatigue,
            stress,
            exerciseMinutes,
            fluidIntakeL
          );

          const checklistTime = new Date(dayDate.getTime() + 8 * 3600000).toISOString();
          insertReportLog.run(
            astro.id,
            checklistTime,
            'checklist_complete',
            `${astro.name} completed daily check-in (Mood: ${mood}/10, Fatigue: ${fatigue}/10, Stress: ${stress}/10, Exercise: ${exerciseMinutes}m, Fluid: ${fluidIntakeL}L).`
          );
        }
      }

      // --- E. Manual Body-Part Soreness, Symptoms, EVAs, and ACTIS Tests ---
      const recentTs = new Date(latestTodayRingMs - 2 * 3600000).toISOString(); // 20:00 UTC today
      const twoDaysAgoTs = new Date(todayUtcMidnight.getTime() - 2 * 86400000 + 14 * 3600000).toISOString();

      if (astro.id === 2) {
        // Dr. Marcus Chen (Sleep-deprived): logs "burned_out" symptom + lower_back soreness 5/10
        insertSymptom.run(astro.id, recentTs, 'burned_out', 8, 'brain');
        insertBodyReport.run(
          astro.id,
          'lower_back',
          5,
          'Lumbar ache from spinal elongation and restless sleep in crew quarters.',
          recentTs
        );
        insertBodyReport.run(
          astro.id,
          'neck',
          4,
          'Mild neck tension after 6 days of short sleep.',
          twoDaysAgoTs
        );
        insertReportLog.run(
          astro.id,
          recentTs,
          'note',
          'Logged symptom burned_out (8/10) and lower_back soreness (5/10).'
        );
      } else if (astro.id === 3) {
        // Spec. Aria Rostova (Radiation spike): head soreness 4/10 during solar storm shelter stay
        insertBodyReport.run(
          astro.id,
          'head',
          4,
          'Mild frontal headache during high-radiation storm shelter protocol.',
          recentTs
        );
        insertReportLog.run(
          astro.id,
          recentTs,
          'note',
          'Solar particle event advisory: relocated to shielded storm bay; logged mild headache (4/10).'
        );
      } else if (astro.id === 5) {
        // Cmdr. Kenji Takahashi: fluid 1.2L (last 3d), ACTIS 820 ng/mL today, logs "dizzy" and chest tightness
        insertActis.run(astro.id, recentTs, 820);
        insertSymptom.run(astro.id, recentTs, 'dizzy', 7, 'head');
        insertSymptom.run(astro.id, recentTs, 'chest_tightness', 7, 'chest');
        insertBodyReport.run(
          astro.id,
          'chest',
          7,
          'Noticeable chest tightness and shortness of breath during ARED warm-up.',
          recentTs
        );
        insertReportLog.run(
          astro.id,
          recentTs,
          'note',
          'Logged symptoms dizzy (7/10), chest tightness (7/10), and ACTIS D-dimer test of 820 ng/mL.'
        );
      } else if (astro.id === 6) {
        // Eng. Sofia Al-Mansoor (Healthy astronaut with EVA 10 hours ago and "joint_pain")
        const evaEndMs = latestTodayRingMs - 10 * 3600000; // 10 hours before latest today reading (12:00 UTC today)
        const evaStartMs = evaEndMs - 6 * 3600000; // 6-hour EVA (06:00 to 12:00 UTC today)
        insertEva.run(
          astro.id,
          new Date(evaStartMs).toISOString(),
          new Date(evaEndMs).toISOString()
        );
        insertSymptom.run(astro.id, recentTs, 'joint_pain', 6, 'left_shoulder');
        insertBodyReport.run(
          astro.id,
          'left_shoulder',
          2,
          'Slight post-ARED shoulder fatigue; full range of motion.',
          twoDaysAgoTs
        );
        insertReportLog.run(
          astro.id,
          recentTs,
          'note',
          'Completed 6-hour EVA 10 hours ago; logged post-EVA joint_pain (6/10).'
        );
      }
    }
  });

  runTransaction();
}

// ============================================================================
// 4. PRINT SUMMARY OF TABLES & LATEST ASTRONAUT METRICS
// ============================================================================

function printSeedSummary() {
  const tables = [
    'spacecraft',
    'astronauts',
    'ring_readings',
    'sleep_sessions',
    'daily_checklists',
    'body_part_reports',
    'symptom_logs',
    'eva_events',
    'actis_tests',
    'alerts',
    'health_scores',
    'report_log',
  ];

  console.log('================================================================================');
  console.log(' ASTRO-VITAL DATABASE SEED COMPLETE — TABLE ROW COUNTS');
  console.log('================================================================================');
  for (const table of tables) {
    const { count } = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get();
    console.log(`  - ${table.padEnd(20)}: ${count.toLocaleString()} rows`);
  }

  console.log('\n================================================================================');
  console.log(' CREW ROSTER, STORIES & LATEST TELEMETRY SNAPSHOT (TODAY)');
  console.log('================================================================================');

  const todayStr = new Date().toISOString().slice(0, 10);
  const getLatestMetric = db.prepare(`
    SELECT value FROM ring_readings
    WHERE astronaut_id = ? AND metric = ?
    ORDER BY timestamp DESC LIMIT 1
  `);
  const getLatestSleep = db.prepare(`
    SELECT * FROM sleep_sessions
    WHERE astronaut_id = ?
    ORDER BY date DESC LIMIT 1
  `);
  const getTodayChecklist = db.prepare(`
    SELECT * FROM daily_checklists
    WHERE astronaut_id = ? AND date = ?
  `);

  for (const astro of ASTRONAUT_PROFILES) {
    const hr = getLatestMetric.get(astro.id, 'resting_heart_rate')?.value;
    const hrv = getLatestMetric.get(astro.id, 'hrv')?.value;
    const spo2 = getLatestMetric.get(astro.id, 'spo2')?.value;
    const temp = getLatestMetric.get(astro.id, 'body_temperature')?.value;
    const radDaily = getLatestMetric.get(astro.id, 'daily_radiation_dose_rate')?.value;
    const radCum = getLatestMetric.get(astro.id, 'cumulative_radiation_dose')?.value;
    const co2 = getLatestMetric.get(astro.id, 'cabin_co2')?.value;
    const sleep = getLatestSleep.get(astro.id);
    const todayCheck = getTodayChecklist.get(astro.id, todayStr);

    console.log(`\n[${astro.id}] ${astro.name} (${astro.ring_id}) — Story: ${astro.story}`);
    console.log(
      `    Ring Vitals : HR=${hr} bpm | HRV=${hrv} ms | SpO2=${spo2}% | Temp=${temp} °C | Cabin CO2=${co2} mmHg`
    );
    console.log(
      `    Sleep (Last): ${sleep.duration_hours} hrs | Deep=${sleep.deep_sleep_pct}% | REM=${sleep.rem_sleep_pct}% | Eff=${sleep.sleep_efficiency}%`
    );
    console.log(
      `    Radiation   : Daily=${radDaily} mSv/day | Cumulative=${radCum} mSv`
    );
    console.log(
      `    Today Login : ${
        todayCheck
          ? `YES (Mood=${todayCheck.mood}, Fatigue=${todayCheck.fatigue}, Stress=${todayCheck.stress}, Ex=${todayCheck.exercise_minutes}m, Fluid=${todayCheck.fluid_intake_l}L)`
          : 'NO (Not logged in today)'
      }`
    );
  }
  console.log('\n================================================================================');
}

if (require.main === module) {
  seedDatabase();
  printSeedSummary();
}

module.exports = {
  seedDatabase,
};
