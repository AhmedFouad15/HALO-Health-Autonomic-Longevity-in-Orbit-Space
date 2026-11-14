/**
 * ============================================================================
 * ASTRO-VITAL // HEALTH THRESHOLDS, SUBJECTIVE CHECK-IN & 3D BODY-PART MAP
 * ============================================================================
 * Cutoff Evaluation Rule (Zero Gaps for Decimals):
 *  - Below criticalLow  (< criticalLow)   => 'red'
 *  - Below warningLow   (< warningLow)    => 'yellow'
 *  - Above criticalHigh (> criticalHigh)  => 'red'
 *  - Above warningHigh  (> warningHigh)   => 'yellow'
 *  - Otherwise                            => 'green'
 *
 * Official NASA / CSA pages referenced:
 *  - NASA HRP Hazards: https://www.nasa.gov/hrp/hazards/
 *  - NASA HRP Risks:   https://www.nasa.gov/hrp/risks/
 *  - CSA Radiation:    https://www.asc-csa.gc.ca/eng/news/articles/2026/2026-02-26-monitoring-radiation-astronaut-health.asp
 * ============================================================================
 */

// ============================================================================
// SECTION 1: AUTOMATED METRIC THRESHOLDS (SINGLE CUTOFF FORMAT — NO GAPS)
// ============================================================================

const METRIC_THRESHOLDS = {
  // Source: General medical reference (AHA adult resting HR 60-100 bpm; athletic/Blueprint & astronaut baseline 50-85 bpm)
  // + NASA/CSA source (https://www.nasa.gov/hrp/risks/ - Risk of Cardiovascular Adaptations)
  resting_heart_rate: {
    unit: 'bpm',
    direction: 'both',
    criticalLow: 45,
    warningLow: 50,
    warningHigh: 85,
    criticalHigh: 100,
    source: 'General medical reference (AHA / Blueprint baseline) + NASA/CSA source (https://www.nasa.gov/hrp/risks/)',
    explanation: 'Measures how many times the heart beats per minute while at rest; microgravity fluid shifts and stress can push it too high or too low.',
  },

  // Source: General medical reference (Oura Ring / wearable RMSSD baseline for healthy adults)
  // VERIFY: Individual HRV varies widely by age/fitness; check if your team prefers a higher or lower baseline.
  hrv: {
    unit: 'ms',
    direction: 'low',
    criticalLow: 30,
    warningLow: 45, // VERIFY: Oura optimal RMSSD cutoff for your crew age group
    source: 'General medical reference (Oura Ring RMSSD baseline) - VERIFY crew age baseline',
    explanation: 'Heart Rate Variability tracks recovery and nervous system balance; a drop means high stress, poor recovery, or illness.',
  },

  // Source: NASA/CSA source (https://www.nasa.gov/hrp/risks/ - Risk of Inadequate Sleep and Irregular Schedules)
  // + General medical reference (astronauts in orbit often average ~6-6.5h; warningLow 6.5, criticalLow 5.5)
  sleep_duration: {
    unit: 'hours',
    direction: 'both',
    criticalLow: 5.5,
    warningLow: 6.5,
    warningHigh: 9.0,
    criticalHigh: 10.5,
    source: 'NASA/CSA source (https://www.nasa.gov/hrp/risks/ - Inadequate Sleep Risk) + General medical reference',
    explanation: 'Total hours of sleep in 24 hours; space station noise and 90-minute sunrises easily disrupt astronaut circadian rhythms.',
  },

  // Source: General medical reference (Sleep Foundation / Oura sleep architecture guidelines for physical restoration)
  deep_sleep_pct: {
    unit: '%',
    direction: 'low',
    criticalLow: 10,
    warningLow: 15,
    source: 'General medical reference (Sleep Foundation / Oura sleep architecture guidelines)',
    explanation: 'Percentage of total sleep spent in deep restorative stage, which is essential for repairing muscles and bones in microgravity.',
  },

  // Source: General medical reference (Sleep Foundation / Oura REM sleep guidelines for memory and mood regulation)
  rem_sleep_pct: {
    unit: '%',
    direction: 'low',
    criticalLow: 13,
    warningLow: 20,
    source: 'General medical reference (Sleep Foundation / Oura REM sleep guidelines)',
    explanation: 'Percentage of sleep spent in REM (dreaming) stage, which restores brain focus, memory, and emotional resilience.',
  },

  // Source: General medical reference (National Sleep Foundation / Oura sleep efficiency score: >=85% is optimal)
  sleep_efficiency: {
    unit: '%',
    direction: 'low',
    criticalLow: 75,
    warningLow: 85,
    source: 'General medical reference (National Sleep Foundation / Oura sleep efficiency standard)',
    explanation: 'Percentage of time in the sleep pod actually spent asleep rather than lying awake.',
  },

  // Source: General medical reference (Standard clinical core body temperature)
  // + NASA/CSA source (https://www.nasa.gov/hrp/hazards/ - Altered gravity impairs sweat evaporation and convective heat loss, raising core temp ~0.5-1°C in space)
  body_temperature: {
    unit: '°C',
    direction: 'both',
    criticalLow: 35.8,
    warningLow: 36.4,
    warningHigh: 37.3, // VERIFY: "Space fever" during exercise/EVA can reach ~37.8°C without infection
    criticalHigh: 37.9,
    source: 'General medical reference + NASA/CSA source (https://www.nasa.gov/hrp/hazards/ - Altered Gravity thermoregulation)',
    explanation: 'Core body temperature; because heat does not rise in microgravity, astronauts overheat faster during exercise and spacewalks.',
  },

  // Source: General medical reference (WHO / clinical pulse oximetry standard)
  // + NASA/CSA source (https://www.nasa.gov/hrp/hazards/ - Hostile/Closed Environments cabin oxygen monitoring)
  spo2: {
    unit: '%',
    direction: 'low',
    criticalLow: 92,
    warningLow: 96,
    source: 'General medical reference (WHO pulse oximetry) + NASA/CSA source (https://www.nasa.gov/hrp/hazards/)',
    explanation: 'Percentage of oxygen carried by red blood cells; drops can signal lung issues or low cabin oxygen levels.',
  },

  // Source: NASA/CSA source (https://www.nasa.gov/hrp/hazards/ & https://www.asc-csa.gc.ca/eng/news/articles/2026/2026-02-26-monitoring-radiation-astronaut-health.asp)
  // ISS typical dose is ~0.3-0.8 mSv/day; deep-space/lunar transit is ~1.0-1.8 mSv/day; Solar Particle Events spike >2.0 mSv/day.
  // VERIFY: Daily operational warning/critical cutoffs depend on whether the mission is in Low Earth Orbit (ISS) or Deep Space (Moon/Mars).
  daily_radiation_dose_rate: {
    unit: 'mSv/day',
    direction: 'high',
    warningHigh: 0.8,  // VERIFY: Elevated solar activity or deep-space transit rate (> 0.8 mSv/day)
    criticalHigh: 2.0, // VERIFY: Solar Particle Event (SPE) / storm shelter threshold (> 2.0 mSv/day)
    source: 'NASA/CSA source (https://www.nasa.gov/hrp/hazards/ & CSA CANS 2026 article) - VERIFY mission orbit cutoffs',
    explanation: 'Daily ionizing and neutron radiation exposure rate; spikes during solar storms require moving to shielded storm shelters.',
  },

  // Source: NASA/CSA source (NASA-STD-3001 career limit is 600 mSv total; a 6-month ISS mission is ~70-150 mSv)
  // Reference: https://www.nasa.gov/hrp/hazards/ & https://www.asc-csa.gc.ca/eng/news/articles/2026/2026-02-26-monitoring-radiation-astronaut-health.asp
  cumulative_radiation_dose: {
    unit: 'mSv',
    direction: 'high',
    warningHigh: 150,  // Above 150 mSv enters multi-mission or Mars transit caution zone
    criticalHigh: 450, // VERIFY: Above 450 mSv approaches NASA's 600 mSv career limit (NASA-STD-3001)
    source: 'NASA/CSA source (NASA-STD-3001 600 mSv career limit & https://www.nasa.gov/hrp/hazards/)',
    explanation: 'Total radiation accumulated by the astronaut across missions compared against NASA’s 600 mSv career safety cap.',
  },

  // Source: Pasted document / general clinical D-dimer reference (NOT confirmed from a NASA page)
  // VERIFY: Source is a pasted document, not a NASA page
  d_dimer: {
    unit: 'ng/mL',
    direction: 'high',
    warningHigh: 500,   // VERIFY: source is a pasted document, not a NASA page
    criticalHigh: 1000, // VERIFY: source is a pasted document, not a NASA page
    source: 'Pasted document / clinical ACTIS D-dimer reference (VERIFY: source is a pasted document, not a NASA page)',
    explanation: 'Fibrin degradation product measured by point-of-care ACTIS blood test to screen for possible venous thromboembolism (blood clots); requires ultrasound confirmation.',
  },

  // Source: Spacecraft ECLSS habitat CO2 partial pressure guideline + NASA HRP Hostile/Closed Environments
  // VERIFY: Spacecraft cabin CO2 warning/critical cutoffs (4.0 / 4.5 mmHg)
  cabin_co2: {
    unit: 'mmHg',
    direction: 'high',
    warningHigh: 4.0,  // VERIFY: Spacecraft cabin CO2 warning cutoff (mmHg)
    criticalHigh: 4.5, // VERIFY: Spacecraft cabin CO2 critical cutoff (mmHg)
    source: 'NASA/CSA source (https://www.nasa.gov/hrp/hazards/ - Hostile/Closed Environments) + ECLSS cabin air reference (VERIFY)',
    explanation: 'Ambient carbon dioxide partial pressure inside the habitat; pockets of high CO2 in microgravity cause headaches, lethargy, and cognitive impairment.',
  },
};

// ============================================================================
// SECTION 2: SUBJECTIVE CHECK-IN THRESHOLDS (1–10 SCALE)
// ============================================================================

const SUBJECTIVE_THRESHOLDS = {
  // 1-10 scale where 10 = great mood, 1 = severe low mood (low is bad)
  mood: {
    unit: 'score (1-10)',
    direction: 'low',
    criticalLow: 4, // Below 4 (1-3) = red
    warningLow: 7,  // Below 7 (4-6) = yellow; 7-10 = green
    source: 'NASA/CSA source (https://www.nasa.gov/hrp/hazards/ - Isolation and Confinement behavioral monitoring)',
    explanation: 'Daily self-reported mood score on a 1–10 scale; low scores indicate isolation stress or morale drop.',
  },

  // 1-10 scale where 1 = fully rested, 10 = extreme exhaustion (high is bad)
  fatigue: {
    unit: 'score (1-10)',
    direction: 'high',
    warningHigh: 4,  // Above 4 (5-7) = yellow
    criticalHigh: 7, // Above 7 (8-10) = red; 1-4 = green
    source: 'NASA/CSA source (https://www.nasa.gov/hrp/risks/ - Risk of Inadequate Sleep and Fatigue)',
    explanation: 'Daily self-reported physical and mental tiredness on a 1–10 scale.',
  },

  // 1-10 scale where 1 = calm, 10 = severe stress/overload (high is bad)
  stress: {
    unit: 'score (1-10)',
    direction: 'high',
    warningHigh: 4,  // Above 4 (5-7) = yellow
    criticalHigh: 7, // Above 7 (8-10) = red; 1-4 = green
    source: 'NASA/CSA source (https://www.nasa.gov/hrp/hazards/ - Isolation, Confinement, and High-Tempo Workload)',
    explanation: 'Daily self-reported psychological workload and tension on a 1–10 scale.',
  },
};

// ============================================================================
// SECTION 3: MANUAL BODY-PART SORENESS THRESHOLDS (0–10 PAIN SCALE)
// ============================================================================
// Rule: 0 to <4 = green, 4 to <7 = yellow (warning from 4), 7 to 10 = red (critical from 7).

const SORENESS_THRESHOLDS = {
  manual_soreness: {
    unit: 'pain (0-10)',
    direction: 'high',
    warningHigh: 3,  // Integer 4+ (or decimal >= 4 handled in evaluateMetric) is yellow
    criticalHigh: 6, // Integer 7+ (or decimal >= 7 handled in evaluateMetric) is red
    yellowMin: 4,    // Explicit inclusive cutoff: yellow from 4
    redMin: 7,       // Explicit inclusive cutoff: red from 7
    source: 'General medical reference (Numeric Pain Rating Scale 0-10: 0-3 mild/normal, 4-6 moderate, 7-10 severe)',
    explanation: 'Astronaut manual soreness or pain rating (0–10) logged by clicking a specific body part on the 3D hologram.',
  },
};

// ============================================================================
// SECTION 4: 3D BODY-PART MAP (16 ANATOMICAL ZONES FOR THE 3D HOLOGRAM)
// ============================================================================
// Note: Shoulders and knees have no automated ring metrics ('manual_soreness' only).

const BODY_PART_MAP = {
  head: {
    id: 'head',
    label: 'Head & Cranium',
    affectedByMetrics: ['body_temperature', 'daily_radiation_dose_rate', 'sleep_duration', 'manual_soreness'],
    spaceflightRisk: 'Cephalad fluid shift (fluid pooling in the head in microgravity) and thermal stress.',
  },
  brain: {
    id: 'brain',
    label: 'Brain & Central Nervous System',
    affectedByMetrics: [
      'sleep_duration',
      'deep_sleep_pct',
      'rem_sleep_pct',
      'sleep_efficiency',
      'hrv',
      'daily_radiation_dose_rate',
      'cumulative_radiation_dose',
      'manual_soreness',
    ],
    spaceflightRisk: 'Risk of Inadequate Sleep, circadian desynchrony, behavioral stress, and cosmic radiation neuro-cognitive effects.',
  },
  eyes: {
    id: 'eyes',
    label: 'Eyes & Optic Nerve',
    affectedByMetrics: ['sleep_duration', 'daily_radiation_dose_rate', 'cumulative_radiation_dose', 'manual_soreness'],
    spaceflightRisk: 'Spaceflight Associated Neuro-ocular Syndrome (SANS: optic disc swelling & vision changes from microgravity fluid shifts) and radiation cataracts.',
  },
  neck: {
    id: 'neck',
    label: 'Neck & Cervical Spine',
    affectedByMetrics: ['sleep_efficiency', 'hrv', 'manual_soreness'],
    spaceflightRisk: 'Cervical spine lengthening in weightlessness and space-suit helmet strain during EVA.',
  },
  heart: {
    id: 'heart',
    label: 'Heart & Cardiovascular System',
    affectedByMetrics: ['resting_heart_rate', 'hrv', 'spo2', 'daily_radiation_dose_rate', 'manual_soreness'],
    spaceflightRisk: 'Cardiovascular deconditioning (heart muscle shrinkage in microgravity), arrhythmias, and radiation-induced vascular damage.',
  },
  lungs: {
    id: 'lungs',
    label: 'Lungs & Respiratory Tract',
    affectedByMetrics: ['spo2', 'resting_heart_rate', 'body_temperature', 'manual_soreness'],
    spaceflightRisk: 'Hostile/Closed Environment cabin air quality, lunar/Martian dust inhalation risk, and reduced oxygen saturation.',
  },
  chest: {
    id: 'chest',
    label: 'Thorax & Upper Torso',
    affectedByMetrics: ['resting_heart_rate', 'spo2', 'cumulative_radiation_dose', 'manual_soreness'],
    spaceflightRisk: 'Thoracic fluid redistribution in zero-G and radiation exposure to blood-forming organs.',
  },
  abdomen: {
    id: 'abdomen',
    label: 'Abdomen & Core Organs',
    affectedByMetrics: ['body_temperature', 'daily_radiation_dose_rate', 'cumulative_radiation_dose', 'manual_soreness'],
    spaceflightRisk: 'Microgravity gastrointestinal slowdown, altered microbiome, and internal organ radiation dose.',
  },
  spine: {
    id: 'spine',
    label: 'Thoracic Spine',
    affectedByMetrics: ['deep_sleep_pct', 'sleep_efficiency', 'manual_soreness'],
    spaceflightRisk: 'Spinal elongation (up to 5 cm in microgravity) and vertebral bone mineral loss.',
  },
  lower_back: {
    id: 'lower_back',
    label: 'Lower Back (Lumbar Spine)',
    affectedByMetrics: ['deep_sleep_pct', 'sleep_efficiency', 'hrv', 'manual_soreness'],
    spaceflightRisk: 'Space Adaptation Back Pain (affecting >50% of astronauts due to spinal stretching) and lumbar disc herniation risk.',
  },
  pelvis: {
    id: 'pelvis',
    label: 'Pelvis & Hips',
    affectedByMetrics: ['deep_sleep_pct', 'cumulative_radiation_dose', 'manual_soreness'],
    spaceflightRisk: 'Severe microgravity bone mineral density loss (1% to 1.5% per month in weight-bearing hip bones) and bone marrow radiation exposure.',
  },
  left_shoulder: {
    id: 'left_shoulder',
    label: 'Left Shoulder Joint',
    affectedByMetrics: ['manual_soreness'],
    spaceflightRisk: 'Pressurized EVA spacesuit shoulder harness trauma and ARED resistive exercise strain.',
  },
  right_shoulder: {
    id: 'right_shoulder',
    label: 'Right Shoulder Joint',
    affectedByMetrics: ['manual_soreness'],
    spaceflightRisk: 'Pressurized EVA spacesuit shoulder harness trauma and ARED resistive exercise strain.',
  },
  left_knee: {
    id: 'left_knee',
    label: 'Left Knee & Lower Leg',
    affectedByMetrics: ['manual_soreness'],
    spaceflightRisk: 'Lower-limb muscle atrophy, cartilage thinning in weightlessness, and treadmill harness loading.',
  },
  right_knee: {
    id: 'right_knee',
    label: 'Right Knee & Lower Leg',
    affectedByMetrics: ['manual_soreness'],
    spaceflightRisk: 'Lower-limb muscle atrophy, cartilage thinning in weightlessness, and treadmill harness loading.',
  },
  legs: {
    id: 'legs',
    label: 'Legs & Calf Veins',
    affectedByMetrics: ['d_dimer', 'manual_soreness'],
    spaceflightRisk: 'Venous stasis, altered blood flow, and deep vein thrombosis (VTE) risk in altered gravity.',
  },
};

// ============================================================================
// SECTION 5: HELPER FUNCTION — evaluateMetric(metricName, value)
// ============================================================================

const ALL_THRESHOLDS = {
  ...METRIC_THRESHOLDS,
  ...SUBJECTIVE_THRESHOLDS,
  ...SORENESS_THRESHOLDS,
};

function evaluateMetric(metricName, value) {
  const rule = ALL_THRESHOLDS[metricName];
  if (!rule) {
    throw new Error(`Unknown metric: "${metricName}"`);
  }
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new Error(`Invalid numeric value for "${metricName}": ${value}`);
  }

  // Special inclusive rule for manual_soreness ("yellow from 4, red from 7")
  if (metricName === 'manual_soreness') {
    if (value >= rule.redMin) return 'red';
    if (value >= rule.yellowMin) return 'yellow';
    return 'green';
  }

  if (rule.criticalLow !== undefined && value < rule.criticalLow) {
    return 'red';
  }
  if (rule.warningLow !== undefined && value < rule.warningLow) {
    return 'yellow';
  }
  if (rule.criticalHigh !== undefined && value > rule.criticalHigh) {
    return 'red';
  }
  if (rule.warningHigh !== undefined && value > rule.warningHigh) {
    return 'yellow';
  }

  return 'green';
}

module.exports = {
  METRIC_THRESHOLDS,
  SUBJECTIVE_THRESHOLDS,
  SORENESS_THRESHOLDS,
  BODY_PART_MAP,
  evaluateMetric,
};
