const path = require('node:path');
const Database = require('better-sqlite3');
const { METRIC_THRESHOLDS, BODY_PART_MAP } = require('../config/thresholds');

// Path to the shared SQLite database file inside the database/ folder
const DB_PATH = path.join(__dirname, 'space_health.db');

// Open (or create) the persistent database file
const db = new Database(DB_PATH);

// Valid automated metric names from config/thresholds.js:
// 'resting_heart_rate', 'hrv', 'sleep_duration', 'deep_sleep_pct',
// 'rem_sleep_pct', 'sleep_efficiency', 'body_temperature', 'spo2',
// 'daily_radiation_dose_rate', 'cumulative_radiation_dose', 'd_dimer', 'cabin_co2'
const VALID_METRICS = Object.keys(METRIC_THRESHOLDS);
const VALID_BODY_PARTS = Object.keys(BODY_PART_MAP);

/**
 * Safely upgrades an existing SQLite database if new columns or updated CHECK constraints
 * were added after the database file was first created.
 */
function migrateExistingTables(customDb) {
  // 1. Add optional exercise_minutes and fluid_intake_l to daily_checklists if missing
  const checklistCols = customDb
    .prepare(`PRAGMA table_info(daily_checklists)`)
    .all()
    .map((c) => c.name);

  if (checklistCols.length > 0) {
    if (!checklistCols.includes('exercise_minutes')) {
      customDb.exec(`ALTER TABLE daily_checklists ADD COLUMN exercise_minutes REAL`);
    }
    if (!checklistCols.includes('fluid_intake_l')) {
      customDb.exec(`ALTER TABLE daily_checklists ADD COLUMN fluid_intake_l REAL`);
    }
  }

  // 2. If ring_readings exists with an older CHECK constraint lacking 'cabin_co2' or 'habitat_sensor', rebuild it
  const ringTableSql = customDb
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'ring_readings'`)
    .get()?.sql;

  if (ringTableSql && (!ringTableSql.includes('cabin_co2') || !ringTableSql.includes('habitat_sensor'))) {
    const metricListSql = VALID_METRICS.map((m) => `'${m}'`).join(', ');
    customDb.exec(`
      ALTER TABLE ring_readings RENAME TO ring_readings_old;
      CREATE TABLE ring_readings (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        astronaut_id INTEGER NOT NULL,
        timestamp TEXT NOT NULL,
        metric TEXT NOT NULL CHECK (metric IN (${metricListSql})),
        value REAL NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('ring', 'spacecraft_sensor', 'habitat_sensor')),
        FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
      );
      INSERT INTO ring_readings (id, astronaut_id, timestamp, metric, value, source)
      SELECT id, astronaut_id, timestamp, metric, value, source FROM ring_readings_old;
      DROP TABLE ring_readings_old;
    `);
  }

  // 3. If body_part_reports or alerts exist without 'legs' in their body_part_id CHECK constraint, rebuild them
  const bodyPartListSql = VALID_BODY_PARTS.map((b) => `'${b}'`).join(', ');
  const bprSql = customDb
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'body_part_reports'`)
    .get()?.sql;

  if (bprSql && !bprSql.includes("'legs'")) {
    customDb.exec(`
      ALTER TABLE body_part_reports RENAME TO body_part_reports_old;
      CREATE TABLE body_part_reports (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        astronaut_id INTEGER NOT NULL,
        body_part_id TEXT NOT NULL CHECK (body_part_id IN (${bodyPartListSql})),
        soreness_level REAL NOT NULL CHECK (soreness_level BETWEEN 0 AND 10),
        note TEXT,
        timestamp TEXT NOT NULL,
        FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
      );
      INSERT INTO body_part_reports (id, astronaut_id, timestamp, body_part_id, soreness_level, note)
      SELECT id, astronaut_id, timestamp, body_part_id, soreness_level, note FROM body_part_reports_old;
      DROP TABLE body_part_reports_old;
    `);
  }

  const alertsSql = customDb
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'alerts'`)
    .get()?.sql;

  if (alertsSql && !alertsSql.includes("'legs'")) {
    customDb.exec(`
      ALTER TABLE alerts RENAME TO alerts_old;
      CREATE TABLE alerts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        astronaut_id INTEGER NOT NULL,
        body_part_id TEXT NOT NULL CHECK (body_part_id IN (${bodyPartListSql})),
        status TEXT NOT NULL CHECK (status IN ('yellow', 'red')),
        metric TEXT NOT NULL,
        reason TEXT NOT NULL,
        state TEXT NOT NULL CHECK (state IN ('active', 'resolved')),
        created_at TEXT NOT NULL,
        resolved_at TEXT,
        FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
      );
      INSERT INTO alerts (id, astronaut_id, body_part_id, status, metric, reason, state, created_at, resolved_at)
      SELECT id, astronaut_id, body_part_id, status, metric, reason, state, created_at, resolved_at FROM alerts_old;
      DROP TABLE alerts_old;
    `);
  }
}

/**
 * Creates all 12 tables and time-series indexes on the given SQLite database connection.
 * Accepts an optional customDb instance so unit tests can pass an in-memory database
 * (new Database(':memory:')) without touching the real space_health.db file.
 */
function initDatabase(customDb = db) {
  // Turn on foreign key enforcement in SQLite
  customDb.pragma('foreign_keys = ON');

  const metricListSql = VALID_METRICS.map((m) => `'${m}'`).join(', ');
  const bodyPartListSql = VALID_BODY_PARTS.map((b) => `'${b}'`).join(', ');

  customDb.exec(`
    -- 1. spacecraft: Stores all active spacecraft in the fleet
    CREATE TABLE IF NOT EXISTS spacecraft (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      mission_start_date TEXT NOT NULL
    );

    -- 2. astronauts: Crew roster linked to a spacecraft and an Oura-style ring ID
    CREATE TABLE IF NOT EXISTS astronauts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      spacecraft_id INTEGER NOT NULL,
      ring_id TEXT NOT NULL UNIQUE,
      FOREIGN KEY (spacecraft_id) REFERENCES spacecraft(id) ON DELETE CASCADE
    );

    -- 3. ring_readings: Automated time-series readings from the ring, spacecraft_sensor, or habitat_sensor
    CREATE TABLE IF NOT EXISTS ring_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      metric TEXT NOT NULL CHECK (metric IN (${metricListSql})),
      value REAL NOT NULL,
      source TEXT NOT NULL CHECK (source IN ('ring', 'spacecraft_sensor', 'habitat_sensor')),
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );

    -- 4. sleep_sessions: Nightly sleep summary from the ring (duration, deep %, REM %, efficiency)
    CREATE TABLE IF NOT EXISTS sleep_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      duration_hours REAL NOT NULL,
      deep_sleep_pct REAL NOT NULL,
      rem_sleep_pct REAL NOT NULL,
      sleep_efficiency REAL NOT NULL,
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );

    -- 5. daily_checklists: Manual daily subjective log + optional exercise_minutes & fluid_intake_l
    CREATE TABLE IF NOT EXISTS daily_checklists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      date TEXT NOT NULL,
      mood INTEGER NOT NULL CHECK (mood BETWEEN 1 AND 10),
      fatigue INTEGER NOT NULL CHECK (fatigue BETWEEN 1 AND 10),
      stress INTEGER NOT NULL CHECK (stress BETWEEN 1 AND 10),
      exercise_minutes REAL,
      fluid_intake_l REAL,
      UNIQUE (astronaut_id, date),
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );

    -- 6. body_part_reports: Manual soreness/pain logged when an astronaut clicks a 3D body part
    CREATE TABLE IF NOT EXISTS body_part_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      body_part_id TEXT NOT NULL CHECK (body_part_id IN (${bodyPartListSql})),
      soreness_level REAL NOT NULL CHECK (soreness_level BETWEEN 0 AND 10),
      note TEXT,
      timestamp TEXT NOT NULL,
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );

    -- 7. alerts: Yellow/Red warnings on specific 3D body parts, tracking active or resolved state
    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      body_part_id TEXT NOT NULL CHECK (body_part_id IN (${bodyPartListSql})),
      status TEXT NOT NULL CHECK (status IN ('yellow', 'red')),
      metric TEXT NOT NULL,
      reason TEXT NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('active', 'resolved')),
      created_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );

    -- 8. health_scores: Historical 0-100 Blueprint overall health optimization scores
    CREATE TABLE IF NOT EXISTS health_scores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      score REAL NOT NULL CHECK (score BETWEEN 0 AND 100),
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );

    -- 9. report_log: Running narrative feed of notes, active/resolved problems, and checklists
    CREATE TABLE IF NOT EXISTS report_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('note', 'problem_active', 'problem_resolved', 'checklist_complete')),
      message TEXT NOT NULL,
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );

    -- 10. symptom_logs: Structured clinical symptoms (severity 1-10) optionally linked to a 3D body part
    CREATE TABLE IF NOT EXISTS symptom_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      symptom_key TEXT NOT NULL,
      severity INTEGER NOT NULL CHECK (severity BETWEEN 1 AND 10),
      body_part_id TEXT CHECK (body_part_id IS NULL OR body_part_id IN (${bodyPartListSql})),
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );

    -- 11. eva_events: Spacewalk (Extravehicular Activity) start and end times for decompression/thermal tracking
    CREATE TABLE IF NOT EXISTS eva_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );

    -- 12. actis_tests: Point-of-care D-dimer blood test results (ng/mL) for VTE screening
    CREATE TABLE IF NOT EXISTS actis_tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      astronaut_id INTEGER NOT NULL,
      timestamp TEXT NOT NULL,
      d_dimer_ng_ml REAL NOT NULL,
      FOREIGN KEY (astronaut_id) REFERENCES astronauts(id) ON DELETE CASCADE
    );
  `);

  migrateExistingTables(customDb);

  customDb.exec(`
    -- Indexes on (astronaut_id, timestamp) for fast time-series queries
    CREATE INDEX IF NOT EXISTS idx_ring_readings_astro_time
      ON ring_readings (astronaut_id, timestamp);

    CREATE INDEX IF NOT EXISTS idx_body_part_reports_astro_time
      ON body_part_reports (astronaut_id, timestamp);

    CREATE INDEX IF NOT EXISTS idx_health_scores_astro_time
      ON health_scores (astronaut_id, timestamp);

    CREATE INDEX IF NOT EXISTS idx_report_log_astro_time
      ON report_log (astronaut_id, timestamp);

    CREATE INDEX IF NOT EXISTS idx_alerts_astro_created
      ON alerts (astronaut_id, created_at);

    CREATE INDEX IF NOT EXISTS idx_symptom_logs_astro_time
      ON symptom_logs (astronaut_id, timestamp);

    CREATE INDEX IF NOT EXISTS idx_eva_events_astro_start
      ON eva_events (astronaut_id, start_time);

    CREATE INDEX IF NOT EXISTS idx_actis_tests_astro_time
      ON actis_tests (astronaut_id, timestamp);
  `);

  return customDb;
}

// Initialize the main database file automatically when db.js is loaded
initDatabase(db);

module.exports = {
  db,
  initDatabase,
};
