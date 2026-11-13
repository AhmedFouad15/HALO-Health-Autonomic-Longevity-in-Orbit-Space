/**
 * ============================================================================
 * ASTRO-VITAL // CLINICAL & SPACEFLIGHT CONDITIONS CONFIGURATION
 * ============================================================================
 * Defines Tier 1 (evaluatable on current telemetry/logs) and Tier 2
 * (requires specialized hardware like ocular OCT/ultrasound) spaceflight
 * conditions, referencing cutoffs directly from config/thresholds.js via
 * template strings so no threshold number is typed by hand.
 *
 * Body-Part Coloring Rule:
 *   - primaryBodyParts[]  : Take the condition's full effective severity ('red' or 'yellow').
 *   - affectedBodyParts[] : All other affected parts not in primaryBodyParts[]
 *                           are set to 'yellow' at most.
 * ============================================================================
 */

const {
  METRIC_THRESHOLDS,
  SUBJECTIVE_THRESHOLDS,
  SORENESS_THRESHOLDS,
} = require('./thresholds');

// Non-threshold operational rule constants (from pasted clinical specification)
const FLUID_LOW_LITERS = 1.5;
const EXERCISE_LOW_MINUTES = 45;
const EVA_WINDOW_HOURS = 24;

const CONDITIONS = [
  // 1. Behavioral & Circadian Strain (Tier 1)
  {
    id: 'behavioral_circadian_strain',
    name: 'Behavioral & Circadian Desynchrony Strain',
    nasaRisk: 'Risk of Inadequate Sleep and Irregular Schedules / Behavioral Health and Performance',
    tier: 1,
    outcomeType: 'advisory',
    evidenceLevel: 'general_nasa_hazard_page',
    trigger: {
      description:
        `Triggered when sleep_duration falls below warningLow (${METRIC_THRESHOLDS.sleep_duration.warningLow} ${METRIC_THRESHOLDS.sleep_duration.unit}) ` +
        `OR sleep_efficiency < warningLow (${METRIC_THRESHOLDS.sleep_efficiency.warningLow}${METRIC_THRESHOLDS.sleep_efficiency.unit}), ` +
        `combined with hrv < warningLow (${METRIC_THRESHOLDS.hrv.warningLow} ${METRIC_THRESHOLDS.hrv.unit}), ` +
        `fatigue > warningHigh (${SUBJECTIVE_THRESHOLDS.fatigue.warningHigh}), or stress > warningHigh (${SUBJECTIVE_THRESHOLDS.stress.warningHigh}).`,
      metrics: [
        { metric: 'sleep_duration', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.sleep_duration.warningLow },
        { metric: 'sleep_efficiency', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.sleep_efficiency.warningLow },
        { metric: 'hrv', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.hrv.warningLow },
        { metric: 'fatigue', cutoffKey: 'warningHigh', value: SUBJECTIVE_THRESHOLDS.fatigue.warningHigh },
        { metric: 'stress', cutoffKey: 'warningHigh', value: SUBJECTIVE_THRESHOLDS.stress.warningHigh },
        { metric: 'mood', cutoffKey: 'warningLow', value: SUBJECTIVE_THRESHOLDS.mood.warningLow },
      ],
      symptoms: ['burned_out', 'insomnia', 'cognitive_fog', 'irritability'],
    },
    requiredEvidence: [
      `sleep_duration < warningLow (${METRIC_THRESHOLDS.sleep_duration.warningLow} ${METRIC_THRESHOLDS.sleep_duration.unit})`,
      `fatigue > warningHigh (${SUBJECTIVE_THRESHOLDS.fatigue.warningHigh}) OR hrv < warningLow (${METRIC_THRESHOLDS.hrv.warningLow} ${METRIC_THRESHOLDS.hrv.unit})`,
    ],
    optionalEvidence: [
      `deep_sleep_pct < warningLow (${METRIC_THRESHOLDS.deep_sleep_pct.warningLow}${METRIC_THRESHOLDS.deep_sleep_pct.unit})`,
      `rem_sleep_pct < warningLow (${METRIC_THRESHOLDS.rem_sleep_pct.warningLow}${METRIC_THRESHOLDS.rem_sleep_pct.unit})`,
      `mood < warningLow (${SUBJECTIVE_THRESHOLDS.mood.warningLow})`,
      `stress > warningHigh (${SUBJECTIVE_THRESHOLDS.stress.warningHigh})`,
    ],
    primaryBodyParts: ['brain'],
    affectedBodyParts: ['brain', 'head', 'eyes'],
    severity: 'yellow',
    guidanceSteps: [
      'Shift habitat Solid-State Lighting Assembly (SLA) to blue-depleted red spectrum 90 minutes before sleep.',
      'Enforce a strict 8-hour protected dark/quiet window in the crew sleep station.',
      'Reduce high-cognitive mission tasks during the circadian trough and perform 10 minutes of paced vagal breathing.',
    ],
    flightSurgeonReference: 'Melatonin, Zolpidem, Modafinil, Armodafinil (unsourced_pasted_document — Flight Surgeon authorization required; no doses specified).',
    sourceUrl: 'https://www.nasa.gov/hrp/risks/',
    verify: true,
  },

  // 2. Acute Radiation Exposure / Solar Particle Event (Tier 1)
  {
    id: 'acute_radiation_spe',
    name: 'Acute Radiation Spike / Solar Particle Event (SPE)',
    nasaRisk: 'Space Radiation Risk (Acute Radiation Syndrome & CANS Neutron Dosimetry)',
    tier: 1,
    outcomeType: 'advisory',
    evidenceLevel: 'general_nasa_hazard_page',
    trigger: {
      description:
        `Triggered when daily_radiation_dose_rate exceeds criticalHigh (${METRIC_THRESHOLDS.daily_radiation_dose_rate.criticalHigh} ${METRIC_THRESHOLDS.daily_radiation_dose_rate.unit}) ` +
        `or warningHigh (${METRIC_THRESHOLDS.daily_radiation_dose_rate.warningHigh} ${METRIC_THRESHOLDS.daily_radiation_dose_rate.unit}), ` +
        `with optional prodromal symptoms (nausea, headache, acute fatigue).`,
      metrics: [
        {
          metric: 'daily_radiation_dose_rate',
          cutoffKey: 'criticalHigh',
          value: METRIC_THRESHOLDS.daily_radiation_dose_rate.criticalHigh,
        },
        {
          metric: 'daily_radiation_dose_rate',
          cutoffKey: 'warningHigh',
          value: METRIC_THRESHOLDS.daily_radiation_dose_rate.warningHigh,
        },
        {
          metric: 'cumulative_radiation_dose',
          cutoffKey: 'warningHigh',
          value: METRIC_THRESHOLDS.cumulative_radiation_dose.warningHigh,
        },
      ],
      symptoms: ['nausea', 'headache', 'anorexia', 'acute_fatigue'],
    },
    requiredEvidence: [
      `daily_radiation_dose_rate > criticalHigh (${METRIC_THRESHOLDS.daily_radiation_dose_rate.criticalHigh} ${METRIC_THRESHOLDS.daily_radiation_dose_rate.unit})`,
    ],
    optionalEvidence: [
      'symptom_logs: nausea or headache',
      `cumulative_radiation_dose > warningHigh (${METRIC_THRESHOLDS.cumulative_radiation_dose.warningHigh} ${METRIC_THRESHOLDS.cumulative_radiation_dose.unit})`,
    ],
    primaryBodyParts: ['brain', 'eyes'],
    affectedBodyParts: ['brain', 'eyes', 'head', 'heart', 'abdomen', 'chest', 'pelvis'],
    severity: 'red',
    guidanceSteps: [
      '[VERIFY STORM-SHELTER PROTOCOL] Immediately relocate crew to the spacecraft high-mass radiation storm shelter (water-wall / polyethylene-shielded bay).',
      'Cancel all scheduled EVAs and minimize time in lightly shielded habitat modules until CANS/dosimeter rate drops below warningHigh.',
      'Maintain high oral hydration and antioxidant-rich Blueprint nutrition rations.',
    ],
    flightSurgeonReference: 'Ondansetron, Filgrastim / Pegfilgrastim (unsourced_pasted_document — Flight Surgeon radiation countermeasure kit reference only).',
    sourceUrl: 'https://www.asc-csa.gc.ca/eng/news/articles/2026/2026-02-26-monitoring-radiation-astronaut-health.asp',
    verify: true,
  },

  // 3. Hypoxia / Cabin Oxygen Drop (Tier 1)
  {
    id: 'hypoxia',
    name: 'Arterial Hypoxia / Cabin Partial-Pressure O2 Drop',
    nasaRisk: 'Hostile/Closed Environment (Decreased Cabin O2 or Pulmonary Dysfunction)',
    tier: 1,
    outcomeType: 'advisory',
    evidenceLevel: 'general_nasa_hazard_page',
    trigger: {
      description:
        `Triggered when spo2 drops below criticalLow (${METRIC_THRESHOLDS.spo2.criticalLow}${METRIC_THRESHOLDS.spo2.unit}) ` +
        `or warningLow (${METRIC_THRESHOLDS.spo2.warningLow}${METRIC_THRESHOLDS.spo2.unit}), especially alongside elevated resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit}).`,
      metrics: [
        { metric: 'spo2', cutoffKey: 'criticalLow', value: METRIC_THRESHOLDS.spo2.criticalLow },
        { metric: 'spo2', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.spo2.warningLow },
        { metric: 'resting_heart_rate', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.resting_heart_rate.warningHigh },
      ],
      symptoms: ['dizzy', 'dizziness', 'dyspnea', 'shortness_of_breath', 'chest_tightness', 'cyanosis'],
    },
    requiredEvidence: [
      `spo2 < warningLow (${METRIC_THRESHOLDS.spo2.warningLow}${METRIC_THRESHOLDS.spo2.unit})`,
    ],
    optionalEvidence: [
      `spo2 < criticalLow (${METRIC_THRESHOLDS.spo2.criticalLow}${METRIC_THRESHOLDS.spo2.unit})`,
      `resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit})`,
      'symptom_logs: dyspnea or dizzy',
    ],
    primaryBodyParts: ['lungs', 'heart'],
    affectedBodyParts: ['lungs', 'heart', 'chest', 'brain'],
    severity: 'red',
    guidanceSteps: [
      'Don portable emergency breathing mask (100% O2 supply) and cease physical exertion immediately.',
      'Cross-check spacecraft ECLSS cabin O2 and total pressure sensors to rule out habitat leak or scrubber fault.',
      'Perform seated pulse-oximetry re-verification after warming fingers to rule out sensor perfusion artifact.',
    ],
    flightSurgeonReference: 'Supplemental Oxygen, Albuterol inhaler (unsourced_pasted_document — if bronchospasm suspected).',
    sourceUrl: 'https://www.nasa.gov/hrp/hazards/',
    verify: true,
  },

  // 4. Kidney Stone (Nephrolithiasis) or Musculoskeletal Trauma (Tier 1)
  {
    id: 'kidney_stone_or_trauma',
    name: 'Suspected Renal Stone (Nephrolithiasis) or Acute Lumbar/Abdominal Trauma',
    nasaRisk: 'Risk of Renal Stone Formation & Bone Fracture Due to Spaceflight-Induced Changes',
    tier: 1,
    outcomeType: 'advisory',
    evidenceLevel: 'unsourced_pasted_document',
    trigger: {
      description:
        `Triggered by manual_soreness >= redMin (${SORENESS_THRESHOLDS.manual_soreness.redMin}/10) or yellowMin (${SORENESS_THRESHOLDS.manual_soreness.yellowMin}/10) ` +
        `in abdomen, lower_back, or pelvis, combined with low daily fluid_intake_l (< ${FLUID_LOW_LITERS} L) or flank/hematuria symptoms.`,
      metrics: [
        { metric: 'manual_soreness', cutoffKey: 'redMin', value: SORENESS_THRESHOLDS.manual_soreness.redMin },
        { metric: 'manual_soreness', cutoffKey: 'yellowMin', value: SORENESS_THRESHOLDS.manual_soreness.yellowMin },
        { metric: 'resting_heart_rate', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.resting_heart_rate.warningHigh },
      ],
      symptoms: ['flank_pain', 'hematuria', 'costovertebral_pain', 'nausea'],
      checklistFields: [{ field: 'fluid_intake_l', comparison: `< ${FLUID_LOW_LITERS}` }],
    },
    requiredEvidence: [
      `manual_soreness >= yellowMin (${SORENESS_THRESHOLDS.manual_soreness.yellowMin}) on abdomen/lower_back/pelvis OR symptom_logs: flank_pain`,
    ],
    optionalEvidence: [
      `daily_checklists.fluid_intake_l < ${FLUID_LOW_LITERS} L`,
      'symptom_logs: hematuria',
      `resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit})`,
    ],
    primaryBodyParts: ['abdomen', 'lower_back'],
    affectedBodyParts: ['abdomen', 'lower_back', 'pelvis'],
    severity: 'red',
    guidanceSteps: [
      'Initiate aggressive oral hydration protocol (target > 2.5 L/day water + potassium citrate countermeasure pack).',
      'Perform urine dipstick test for microscopic hematuria and pH tracking.',
      'Suspend heavy ARED axial spinal loading until acute flank vs. mechanical lumbar pain is differentiated.',
    ],
    flightSurgeonReference: 'Potassium Citrate, Tamsulosin, Ketorolac, Ibuprofen, Acetaminophen (unsourced_pasted_document).',
    sourceUrl: 'https://www.nasa.gov/hrp/risks/',
    verify: true,
  },

  // 5. Space Motion Sickness or Dehydration (Tier 1)
  {
    id: 'motion_sickness_or_dehydration',
    name: 'Space Adaptation Motion Sickness (SMS) or Hypovolemic Dehydration',
    nasaRisk: 'Sensorimotor Alterations & Fluid-Electrolyte Shifts in Altered Gravity',
    tier: 1,
    outcomeType: 'advisory',
    evidenceLevel: 'unsourced_pasted_document',
    trigger: {
      description:
        `Triggered by logged nausea/vertigo/vomiting symptoms or daily_checklists.fluid_intake_l < ${FLUID_LOW_LITERS} L, ` +
        `accompanied by resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit}) ` +
        `or hrv < warningLow (${METRIC_THRESHOLDS.hrv.warningLow} ${METRIC_THRESHOLDS.hrv.unit}).`,
      metrics: [
        { metric: 'resting_heart_rate', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.resting_heart_rate.warningHigh },
        { metric: 'hrv', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.hrv.warningLow },
      ],
      symptoms: ['nausea', 'vertigo', 'vomiting', 'dizziness'],
      checklistFields: [{ field: 'fluid_intake_l', comparison: `< ${FLUID_LOW_LITERS}` }],
    },
    requiredEvidence: [
      `symptom_logs: nausea/vertigo OR daily_checklists.fluid_intake_l < ${FLUID_LOW_LITERS} L`,
    ],
    optionalEvidence: [
      `resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit})`,
      `hrv < warningLow (${METRIC_THRESHOLDS.hrv.warningLow} ${METRIC_THRESHOLDS.hrv.unit})`,
      `fatigue > warningHigh (${SUBJECTIVE_THRESHOLDS.fatigue.warningHigh})`,
    ],
    primaryBodyParts: ['abdomen', 'head'],
    affectedBodyParts: ['head', 'brain', 'abdomen'],
    severity: 'yellow',
    guidanceSteps: [
      'Administer oral rehydration salts (isotonic electrolyte solution) in small, frequent sips.',
      'Minimize rapid pitch/roll head movements and anchor visual orientation to habitat deck references.',
      'Rest in a cool, well-ventilated crew station module until vestibular adaptation stabilizes.',
    ],
    flightSurgeonReference: 'Promethazine, Meclizine, Scopolamine, Ondansetron (unsourced_pasted_document).',
    sourceUrl: 'https://www.nasa.gov/hrp/hazards/',
    verify: true,
  },

  // 6. Latent Viral Reactivation / Immune Dysregulation (Tier 1)
  {
    id: 'viral_reactivation',
    name: 'Suspected Latent Viral Reactivation or Febrile Immune Shift',
    nasaRisk: 'Risk of Adverse Health Outcomes & Decrements in Performance Due to Host-Microorganism Interactions',
    tier: 1,
    outcomeType: 'advisory',
    evidenceLevel: 'general_nasa_hazard_page',
    trigger: {
      description:
        `Triggered when body_temperature exceeds warningHigh (${METRIC_THRESHOLDS.body_temperature.warningHigh} ${METRIC_THRESHOLDS.body_temperature.unit}) ` +
        `or criticalHigh (${METRIC_THRESHOLDS.body_temperature.criticalHigh} ${METRIC_THRESHOLDS.body_temperature.unit}), ` +
        `together with hrv < warningLow (${METRIC_THRESHOLDS.hrv.warningLow} ${METRIC_THRESHOLDS.hrv.unit}) and high stress/fatigue or rash/malaise symptoms.`,
      metrics: [
        { metric: 'body_temperature', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.body_temperature.warningHigh },
        { metric: 'body_temperature', cutoffKey: 'criticalHigh', value: METRIC_THRESHOLDS.body_temperature.criticalHigh },
        { metric: 'hrv', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.hrv.warningLow },
        { metric: 'resting_heart_rate', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.resting_heart_rate.warningHigh },
      ],
      symptoms: ['rash', 'fever_chills', 'swollen_lymph_nodes', 'malaise'],
    },
    requiredEvidence: [
      `body_temperature > warningHigh (${METRIC_THRESHOLDS.body_temperature.warningHigh} ${METRIC_THRESHOLDS.body_temperature.unit})`,
      `hrv < warningLow (${METRIC_THRESHOLDS.hrv.warningLow} ${METRIC_THRESHOLDS.hrv.unit})`,
    ],
    optionalEvidence: [
      'symptom_logs: rash or malaise',
      `stress > warningHigh (${SUBJECTIVE_THRESHOLDS.stress.warningHigh})`,
      `fatigue > warningHigh (${SUBJECTIVE_THRESHOLDS.fatigue.warningHigh})`,
    ],
    primaryBodyParts: ['head', 'chest'],
    affectedBodyParts: ['head', 'chest', 'abdomen'],
    severity: 'yellow',
    guidanceSteps: [
      'Confirm core temperature at rest (at least 60 minutes after ARED exercise to rule out microgravity exercise hyperthermia).',
      'Increase rest allocation, isolate personal hygiene items, and log skin/mucosal observations for EBV/VZV/CMV reactivation.',
      'Follow Blueprint immune-support micronutrient protocol (Vitamin D3, Zinc, Polyphenols) and prioritize > 8 hours sleep.',
    ],
    flightSurgeonReference: 'Valacyclovir, Acyclovir, Acetaminophen, Ibuprofen (unsourced_pasted_document).',
    sourceUrl: 'https://www.nasa.gov/hrp/risks/',
    verify: true,
  },

  // 7. Cardiovascular & Musculoskeletal Deconditioning (Tier 1)
  {
    id: 'deconditioning',
    name: 'Microgravity Cardiovascular & Musculoskeletal Deconditioning',
    nasaRisk: 'Risk of Cardiovascular Adaptations & Bone/Muscle Loss in Altered Gravity',
    tier: 1,
    outcomeType: 'advisory',
    evidenceLevel: 'unsourced_pasted_document',
    trigger: {
      description:
        `Triggered by low daily exercise compliance (daily_checklists.exercise_minutes < ${EXERCISE_LOW_MINUTES}) combined with ` +
        `elevated resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit}), ` +
        `low deep_sleep_pct < warningLow (${METRIC_THRESHOLDS.deep_sleep_pct.warningLow}${METRIC_THRESHOLDS.deep_sleep_pct.unit}), or lower-limb/back soreness.`,
      metrics: [
        { metric: 'resting_heart_rate', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.resting_heart_rate.warningHigh },
        { metric: 'deep_sleep_pct', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.deep_sleep_pct.warningLow },
        { metric: 'hrv', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.hrv.warningLow },
      ],
      symptoms: ['orthostatic_lightheadedness', 'muscle_weakness'],
      checklistFields: [{ field: 'exercise_minutes', comparison: `< ${EXERCISE_LOW_MINUTES}` }],
    },
    requiredEvidence: [
      `daily_checklists.exercise_minutes < ${EXERCISE_LOW_MINUTES}`,
      `resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit}) OR deep_sleep_pct < warningLow (${METRIC_THRESHOLDS.deep_sleep_pct.warningLow}${METRIC_THRESHOLDS.deep_sleep_pct.unit})`,
    ],
    optionalEvidence: [
      `manual_soreness >= yellowMin (${SORENESS_THRESHOLDS.manual_soreness.yellowMin}) on spine/lower_back/pelvis/left_knee/right_knee`,
    ],
    primaryBodyParts: ['legs', 'heart'],
    affectedBodyParts: ['heart', 'spine', 'lower_back', 'pelvis', 'left_knee', 'right_knee', 'legs'],
    severity: 'yellow',
    guidanceSteps: [
      'Resume full 90-minute daily countermeasure block (45 min ARED resistive loading + 30 min CEVIS/T2 aerobic interval training).',
      'Utilize Lower Body Negative Pressure (LBNP) garment session to counter cephalad fluid shift and maintain vascular tone.',
      'Ensure adequate protein, leucine, and Vitamin D3/K2 intake per Space Blueprint longevity protocol.',
    ],
    flightSurgeonReference: 'Bisphosphonates (Alendronate / Zoledronic acid), Vitamin D3 / Calcium supplementation (unsourced_pasted_document).',
    sourceUrl: 'https://www.nasa.gov/hrp/hazards/',
    verify: true,
  },

  // 8. Decompression Sickness (DCS) Post-EVA (Tier 1)
  {
    id: 'decompression_sickness',
    name: 'Suspected Post-EVA Decompression Sickness (DCS)',
    nasaRisk: 'Risk of Decompression Sickness During Extravehicular Activity (EVA)',
    tier: 1,
    outcomeType: 'advisory',
    evidenceLevel: 'unsourced_pasted_document',
    trigger: {
      description:
        `Triggered when an eva_events record ended within the last ${EVA_WINDOW_HOURS} hours AND the astronaut reports ` +
        `joint soreness (manual_soreness >= yellowMin ${SORENESS_THRESHOLDS.manual_soreness.yellowMin}/10 on shoulders/knees), ` +
        `spo2 < warningLow (${METRIC_THRESHOLDS.spo2.warningLow}${METRIC_THRESHOLDS.spo2.unit}), or neurological/skin bends symptoms.`,
      metrics: [
        { metric: 'manual_soreness', cutoffKey: 'yellowMin', value: SORENESS_THRESHOLDS.manual_soreness.yellowMin },
        { metric: 'spo2', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.spo2.warningLow },
      ],
      symptoms: ['joint_pain', 'joint_bends_pain', 'skin_mottling', 'paresthesia', 'chest_chokes'],
      requiresRecentEvaWithinHours: EVA_WINDOW_HOURS,
    },
    requiredEvidence: [
      `eva_events within last ${EVA_WINDOW_HOURS}h`,
      `manual_soreness >= yellowMin (${SORENESS_THRESHOLDS.manual_soreness.yellowMin}) on joint OR symptom_logs: joint_pain/joint_bends_pain/paresthesia`,
    ],
    optionalEvidence: [
      `spo2 < warningLow (${METRIC_THRESHOLDS.spo2.warningLow}${METRIC_THRESHOLDS.spo2.unit})`,
      `resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit})`,
    ],
    // Default fallback primaryBodyParts if no specific joint body_part_id was logged on the symptom/soreness
    primaryBodyParts: ['left_shoulder', 'right_shoulder', 'left_knee', 'right_knee'],
    affectedBodyParts: ['left_shoulder', 'right_shoulder', 'left_knee', 'right_knee', 'lungs', 'brain'],
    severity: 'red',
    guidanceSteps: [
      'Immediately place astronaut on 100% Aviator Breathing Oxygen via tight-fitting mask (denitrogenation protocol).',
      'Immobilize and rest the affected limb; do NOT massage sore joints after an EVA.',
      'Prepare airlock/suit recompression protocol and notify Flight Surgeon via priority telemetry.',
    ],
    flightSurgeonReference: '100% Normobaric / Hyperbaric Oxygen, IV Isotonic Fluids, Aspirin / NSAIDs (unsourced_pasted_document — per Flight Surgeon protocol).',
    sourceUrl: 'https://www.nasa.gov/hrp/risks/',
    verify: true,
  },

  // 9. Cabin CO2 Hypercapnia (Tier 1)
  {
    id: 'cabin_co2_hypercapnia',
    name: 'Cabin CO2 Elevation / Mild Hypercapnia Exposure',
    nasaRisk: 'Hostile/Closed Environment (Elevated Habitat Carbon Dioxide Partial Pressure)',
    tier: 1,
    outcomeType: 'advisory',
    evidenceLevel: 'unsourced_pasted_document',
    trigger: {
      description:
        `Triggered when habitat_sensor cabin_co2 exceeds warningHigh (${METRIC_THRESHOLDS.cabin_co2.warningHigh} ${METRIC_THRESHOLDS.cabin_co2.unit}) ` +
        `or criticalHigh (${METRIC_THRESHOLDS.cabin_co2.criticalHigh} ${METRIC_THRESHOLDS.cabin_co2.unit}), ` +
        `especially with headache, lethargy, or head manual_soreness >= yellowMin (${SORENESS_THRESHOLDS.manual_soreness.yellowMin}/10).`,
      metrics: [
        { metric: 'cabin_co2', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.cabin_co2.warningHigh },
        { metric: 'cabin_co2', cutoffKey: 'criticalHigh', value: METRIC_THRESHOLDS.cabin_co2.criticalHigh },
        { metric: 'manual_soreness', cutoffKey: 'yellowMin', value: SORENESS_THRESHOLDS.manual_soreness.yellowMin },
      ],
      symptoms: ['headache', 'lethargy', 'mental_slowness', 'flushing'],
    },
    requiredEvidence: [
      `cabin_co2 > warningHigh (${METRIC_THRESHOLDS.cabin_co2.warningHigh} ${METRIC_THRESHOLDS.cabin_co2.unit})`,
    ],
    optionalEvidence: [
      `cabin_co2 > criticalHigh (${METRIC_THRESHOLDS.cabin_co2.criticalHigh} ${METRIC_THRESHOLDS.cabin_co2.unit})`,
      `manual_soreness >= yellowMin (${SORENESS_THRESHOLDS.manual_soreness.yellowMin}) on head`,
      'symptom_logs: headache',
    ],
    primaryBodyParts: ['head'],
    affectedBodyParts: ['head', 'brain', 'lungs'],
    severity: 'yellow',
    guidanceSteps: [
      'Turn on portable inter-module ventilation fans immediately to disperse stagnant microgravity CO2 pockets around the face.',
      'Inspect CDRA (Carbon Dioxide Removal Assembly) / LiOH scrubber cartridges and relocate crew to a lower-CO2 module.',
      'Re-assess headache and cognitive alertness 30 minutes after airflow restoration.',
    ],
    flightSurgeonReference: 'Acetaminophen, Ibuprofen (unsourced_pasted_document — for secondary hypercapnic headache only after ventilation is restored).',
    sourceUrl: 'https://www.nasa.gov/hrp/hazards/',
    verify: true,
  },

  // 10. Venous Thromboembolism / Spaceflight VTE (Tier 1 — outcomeType: 'needs_confirmation')
  {
    id: 'venous_thromboembolism',
    name: 'Spaceflight Venous Thromboembolism (VTE) Screening Pathway',
    nasaRisk: 'Risk of Cardiovascular Adaptations & Spaceflight Venous Thrombosis',
    tier: 1,
    outcomeType: 'needs_confirmation',
    evidenceLevel: 'unsourced_pasted_document',
    trigger: {
      description:
        `Two-stage screening pathway (NEVER a confirmed diagnosis without ultrasound): ` +
        `Stage 1 (ACTIS Recommended): resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit}) ` +
        `AND daily_checklists.fluid_intake_l < ${FLUID_LOW_LITERS} L. ` +
        `Stage 2 (Possible VTE - Needs Ultrasound Confirmation): actis_tests d_dimer >= warningHigh (${METRIC_THRESHOLDS.d_dimer.warningHigh} ${METRIC_THRESHOLDS.d_dimer.unit}), ` +
        `critical above criticalHigh (${METRIC_THRESHOLDS.d_dimer.criticalHigh} ${METRIC_THRESHOLDS.d_dimer.unit}).`,
      stage1_actis_recommended: {
        resting_heart_rate_gt: METRIC_THRESHOLDS.resting_heart_rate.warningHigh,
        fluid_intake_l_lt: FLUID_LOW_LITERS,
      },
      stage2_possible_vte: {
        d_dimer_gte: METRIC_THRESHOLDS.d_dimer.warningHigh,
        d_dimer_critical_gt: METRIC_THRESHOLDS.d_dimer.criticalHigh,
      },
      confirmationRequired: 'Diagnostic venous compression/Doppler ultrasound (jugular & lower-extremity veins) — hardware not automated in ring/ACTIS.',
      metrics: [
        { metric: 'resting_heart_rate', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.resting_heart_rate.warningHigh },
        { metric: 'd_dimer', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.d_dimer.warningHigh },
        { metric: 'd_dimer', cutoffKey: 'criticalHigh', value: METRIC_THRESHOLDS.d_dimer.criticalHigh },
      ],
      symptoms: ['unilateral_leg_swelling', 'neck_vein_distension', 'calf_pain'],
    },
    requiredEvidence: [
      `Stage 1: resting_heart_rate > warningHigh (${METRIC_THRESHOLDS.resting_heart_rate.warningHigh} ${METRIC_THRESHOLDS.resting_heart_rate.unit}) AND fluid_intake_l < ${FLUID_LOW_LITERS} L`,
      `Stage 2: actis_tests.d_dimer_ng_ml >= warningHigh (${METRIC_THRESHOLDS.d_dimer.warningHigh} ${METRIC_THRESHOLDS.d_dimer.unit})`,
    ],
    optionalEvidence: [
      `manual_soreness >= yellowMin (${SORENESS_THRESHOLDS.manual_soreness.yellowMin}) on legs or neck`,
      `spo2 < warningLow (${METRIC_THRESHOLDS.spo2.warningLow}${METRIC_THRESHOLDS.spo2.unit})`,
    ],
    primaryBodyParts: ['legs'],
    affectedBodyParts: ['legs', 'neck', 'heart', 'lungs'],
    severity: 'red',
    guidanceSteps: [
      'Stage 1 Action: Perform point-of-care ACTIS capillary D-dimer blood test and increase oral fluid intake.',
      `Stage 2 Action (if D-dimer >= ${METRIC_THRESHOLDS.d_dimer.warningHigh} ${METRIC_THRESHOLDS.d_dimer.unit}): Flag as POSSIBLE VTE (NEEDS ULTRASOUND CONFIRMATION); avoid vigorous limb massage or Valsalva maneuvers.`,
      'Schedule tele-guided onboard ultrasound of internal jugular and lower-extremity veins with Earth Flight Surgeon review.',
    ],
    flightSurgeonReference: 'Enoxaparin (LMWH), Apixaban (unsourced_pasted_document — Anticoagulation initiated ONLY after Flight Surgeon ultrasound confirmation).',
    sourceUrl: 'https://www.nasa.gov/hrp/risks/',
    verify: true,
  },

  // 11. Spaceflight Associated Neuro-ocular Syndrome — SANS (Tier 2 — outcomeType: 'needs_confirmation')
  {
    id: 'sans',
    name: 'Spaceflight Associated Neuro-ocular Syndrome (SANS)',
    nasaRisk: 'Risk of Spaceflight Associated Neuro-ocular Syndrome (SANS)',
    tier: 2,
    outcomeType: 'needs_confirmation',
    evidenceLevel: 'general_nasa_hazard_page',
    trigger: {
      description:
        `Tier 2 condition requiring onboard Optical Coherence Tomography (OCT), funduscopy, or ocular ultrasound hardware not present in ring/checklist stream. ` +
        `Suspected when visual_acuity_change / globe_flattening symptoms or eye soreness are logged alongside chronic cephalad fluid shift or elevated cabin_co2 > warningHigh (${METRIC_THRESHOLDS.cabin_co2.warningHigh} ${METRIC_THRESHOLDS.cabin_co2.unit}).`,
      requiredHardware: ['Optical Coherence Tomography (OCT)', 'Ocular B-Scan Ultrasound', 'Fundus Camera'],
      metrics: [
        { metric: 'cabin_co2', cutoffKey: 'warningHigh', value: METRIC_THRESHOLDS.cabin_co2.warningHigh },
        { metric: 'sleep_duration', cutoffKey: 'warningLow', value: METRIC_THRESHOLDS.sleep_duration.warningLow },
      ],
      symptoms: ['hyperopic_vision_shift', 'blurred_near_vision', 'scotoma', 'retro_orbital_pressure'],
    },
    requiredEvidence: [
      'Hardware confirmation required: OCT retinal nerve fiber layer / optic disc edema scan or ocular ultrasound',
    ],
    optionalEvidence: [
      'symptom_logs: hyperopic_vision_shift or blurred_near_vision',
      `cabin_co2 > warningHigh (${METRIC_THRESHOLDS.cabin_co2.warningHigh} ${METRIC_THRESHOLDS.cabin_co2.unit})`,
    ],
    primaryBodyParts: ['eyes'],
    affectedBodyParts: ['eyes', 'head', 'brain'],
    severity: 'yellow',
    guidanceSteps: [
      'Cannot be confirmed from wearable telemetry alone: schedule onboard Optical Coherence Tomography (OCT) and ocular ultrasound session.',
      'Adjust adjustable-focus Space Anticipation Glasses for near-vision tasks.',
      `Utilize Lower Body Negative Pressure (LBNP) countermeasure and verify habitat CO2 stays below ${METRIC_THRESHOLDS.cabin_co2.warningHigh} ${METRIC_THRESHOLDS.cabin_co2.unit}.`,
    ],
    flightSurgeonReference: 'B-Vitamin Folate/B12/B6 one-carbon metabolism protocol, Acetazolamide (unsourced_pasted_document — Flight Surgeon investigation only).',
    sourceUrl: 'https://www.nasa.gov/hrp/risks/',
    verify: true,
  },
];

module.exports = {
  CONDITIONS,
};
