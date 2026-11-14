const assert = require('node:assert/strict');
const { evaluateMetric, METRIC_THRESHOLDS, BODY_PART_MAP } = require('../config/thresholds');

const testCases = [
  // 1. Decimal value that used to fall in the 85-86 gap -> now cleanly 'yellow'
  { metric: 'resting_heart_rate', value: 85.5, expected: 'yellow', note: 'Decimal 85.5 bpm (above warningHigh 85)' },

  // 2. Exact upper normal boundary -> 'green'
  { metric: 'resting_heart_rate', value: 85, expected: 'green', note: 'Exact boundary 85 bpm is still green' },

  // 3. Exact lower normal boundary -> 'green'
  { metric: 'resting_heart_rate', value: 50, expected: 'green', note: 'Exact boundary 50 bpm is still green' },

  // 4. Decimal just below warningLow -> 'yellow'
  { metric: 'resting_heart_rate', value: 49.9, expected: 'yellow', note: 'Decimal 49.9 bpm (below warningLow 50)' },

  // 5. Critical high heart rate -> 'red'
  { metric: 'resting_heart_rate', value: 100.1, expected: 'red', note: 'Decimal 100.1 bpm (above criticalHigh 100)' },

  // 6. Sleep duration decimal in warning low (warningLow is 6.5) -> 'yellow'
  { metric: 'sleep_duration', value: 6.45, expected: 'yellow', note: 'Decimal 6.45 hours (below warningLow 6.5)' },

  // 7. Sleep duration critical low -> 'red'
  { metric: 'sleep_duration', value: 5.4, expected: 'red', note: 'Decimal 5.4 hours (below criticalLow 5.5)' },

  // 8. Body temperature decimal in warning high -> 'yellow'
  { metric: 'body_temperature', value: 37.35, expected: 'yellow', note: 'Decimal 37.35 °C (above warningHigh 37.3)' },

  // 9. Daily radiation dose rate normal boundary -> 'green'
  { metric: 'daily_radiation_dose_rate', value: 0.8, expected: 'green', note: 'Exact boundary 0.8 mSv/day is green' },

  // 10. Daily radiation dose rate decimal warning -> 'yellow'
  { metric: 'daily_radiation_dose_rate', value: 0.81, expected: 'yellow', note: 'Decimal 0.81 mSv/day (above warningHigh 0.8)' },

  // 11. Subjective mood (low is bad) -> 'yellow' and 'red'
  { metric: 'mood', value: 6, expected: 'yellow', note: 'Subjective mood 6/10 (< warningLow 7)' },
  { metric: 'mood', value: 3, expected: 'red', note: 'Subjective mood 3/10 (< criticalLow 4)' },

  // 12. Manual body-part soreness ("yellow from 4, red from 7")
  { metric: 'manual_soreness', value: 3.9, expected: 'green', note: 'Soreness 3.9/10 (< 4 is green)' },
  { metric: 'manual_soreness', value: 4, expected: 'yellow', note: 'Soreness exact boundary 4/10 (yellow from 4)' },
  { metric: 'manual_soreness', value: 7, expected: 'red', note: 'Soreness exact boundary 7/10 (red from 7)' },
];

console.log('Running ASTRO-VITAL Thresholds & Decimal Boundary Tests...\n');

let passed = 0;
for (const tc of testCases) {
  const actual = evaluateMetric(tc.metric, tc.value);
  assert.equal(
    actual,
    tc.expected,
    `FAILED: ${tc.metric}(${tc.value}) -> expected ${tc.expected}, got ${actual}`
  );
  passed++;
  console.log(`  PASS [${passed.toString().padStart(2, '0')}]: ${tc.metric} = ${tc.value} => '${actual}' (${tc.note})`);
}

// Verify sleep_duration cutoffs (warningLow 6.5, criticalLow 5.5) and shoulders/knees manual_soreness only
assert.equal(METRIC_THRESHOLDS.sleep_duration.warningLow, 6.5);
assert.equal(METRIC_THRESHOLDS.sleep_duration.criticalLow, 5.5);
for (const joint of ['left_shoulder', 'right_shoulder', 'left_knee', 'right_knee']) {
  assert.deepEqual(BODY_PART_MAP[joint].affectedByMetrics, ['manual_soreness']);
}
console.log('  PASS [16]: sleep_duration uses warningLow=6.5 & criticalLow=5.5; shoulders & knees use manual_soreness only.');

console.log(`\nAll ${passed + 1}/${testCases.length + 1} threshold tests passed with zero gaps!`);
