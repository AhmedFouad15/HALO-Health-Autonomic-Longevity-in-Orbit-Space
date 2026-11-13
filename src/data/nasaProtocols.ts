import { AnatomicalZoneId } from '../types/halo';

export interface BlueprintHabitDef {
  id: string;
  title: string;
  pillar: 'Supplementation' | 'Nutrition' | 'Exercise' | 'Sleep' | 'Radiation';
  detail: string;
}

export const BLUEPRINT_HABITS: BlueprintHabitDef[] = [
  {
    id: 'supplements_stack',
    title: 'Blueprint Longevity Stack',
    pillar: 'Supplementation',
    detail: 'NAD+ precursor, Vitamin D3 + K2 (bone preservation), Omega-3 EPA/DHA, and Creatine 5g.',
  },
  {
    id: 'metabolic_window',
    title: 'Time-Restricted Metabolic Window',
    pillar: 'Nutrition',
    detail: 'Complete high-polyphenol orbital nutrition intake at least 5 hours before sleep anchor.',
  },
  {
    id: 'ared_resistance',
    title: 'ARED Heavy Resistance Session',
    pillar: 'Exercise',
    detail: '45-min squats, deadlifts, and heel raises to arrest microgravity bone density loss (1–1.5%/mo).',
  },
  {
    id: 'zone2_cardio',
    title: 'Cycle Ergometer / T2 Zone-2 + Mobility',
    pillar: 'Exercise',
    detail: '30-min aerobic cardiovascular load plus spinal decompression and joint range stretches.',
  },
  {
    id: 'radiation_mitigation',
    title: 'Dosimetry & Antioxidant Protocol',
    pillar: 'Radiation',
    detail: 'Verify personal dosimeter log, intake astaxanthin/polyphenols, confirm storm-shelter readiness.',
  },
  {
    id: 'circadian_winddown',
    title: '60-Min Zero-Screen Wind-Down',
    pillar: 'Sleep',
    detail: 'Shift cabin lighting to amber-dim (<2700K), breathing cadence to lower pre-sleep RHR.',
  },
  {
    id: 'sleep_recovery_stack',
    title: 'Sleep Architecture Recovery Stack',
    pillar: 'Sleep',
    detail: 'Magnesium glycinate, L-theanine, low-dose 300 mcg melatonin aligned to 21:30 UTC anchor.',
  },
];

export interface NasaZoneProtocol {
  id: AnatomicalZoneId;
  label: string;
  systemName: string;
  cameraFocus: { position: [number, number, number]; target: [number, number, number] };
  healthyGuidance: string;
  whatHappensInSpace: string;
  nasaCountermeasures: string[];
  sorenessActions: string[];
  blueprintLongevityPairing: string;
  hardwareReference: string;
}

export const NASA_ZONE_PROTOCOLS: Record<AnatomicalZoneId, NasaZoneProtocol> = {
  cranial_ocular: {
    id: 'cranial_ocular',
    label: 'Cranial & Ocular (SANS)',
    systemName: 'Neuro-Vestibular & Optic Nerve',
    cameraFocus: { position: [0.65, 1.82, 1.35], target: [0, 1.66, 0] },
    healthyGuidance:
      'Intracranial fluid distribution and optic disc telemetry are within nominal baselines. Maintain circadian light discipline.',
    whatHappensInSpace:
      'In microgravity, ~2 liters of fluid shift cephalad toward the head, elevating intracranial pressure and flattening the posterior sclera—known as Spaceflight-Associated Neuro-Ocular Syndrome (SANS)—while solar/cosmic radiation stresses neural tissue.',
    nasaCountermeasures: [
      'Execute 30-min Lower Body Negative Pressure (LBNP / Chibis) session to draw fluid caudally.',
      'Perform scheduled Optical Coherence Tomography (OCT) and ocular ultrasound scan.',
      'Check cabin CO2 partial pressure (<2.0 mmHg) to avoid cerebral vasodilation.',
    ],
    sorenessActions: [
      'Reduce bright screen glare immediately and dim station ambient LEDs.',
      'Log headache or visual blur severity for Earth Flight Surgeon OCT review.',
      'Hydrate with electrolyte balance (avoid excessive sodium load before sleep).',
    ],
    blueprintLongevityPairing:
      'Blueprint Neuro-Sleep Protocol: 300 mcg melatonin, omega-3 DHA, and strict zero-screen 60m wind-down to protect glymphatic clearance.',
    hardwareReference: 'OCT-2 Scanner · LBNP Suit · Dosimeter Array',
  },
  cervical_spine: {
    id: 'cervical_spine',
    label: 'Cervical & Upper Spine',
    systemName: 'Axial Skeleton & Intervertebral Discs',
    cameraFocus: { position: [0.85, 1.55, 1.45], target: [0, 1.45, 0] },
    healthyGuidance:
      'Cervical alignment and paraspinal muscle tone are balanced. Continue morning mobility decompression.',
    whatHappensInSpace:
      'Loss of gravitational axial compression causes intervertebral discs to swell with fluid, elongating the spine by up to 5 cm and inducing cervical stiffness or microgravity backache.',
    nasaCountermeasures: [
      'Perform gentle axial-loading bungee posture drills and thoracic extension.',
      'Avoid sudden rotational helmet or EVA suit neck torque for 12 hours.',
      'Apply 15-min targeted heat therapy and isometric neck stabilization.',
    ],
    sorenessActions: [
      'Pause heavy overhead ARED shoulder presses today; switch to isometric holds.',
      'Perform slow chin-tuck and scapular retraction mobility sets (3x10).',
      'Update Blueprint soreness log so Command adjusts EVA readiness.',
    ],
    blueprintLongevityPairing:
      'Blueprint Structural Stack: Collagen peptides + Vitamin C + targeted cervical mobility sequence.',
    hardwareReference: 'ARED Isometric Harness · Crew Quarters Posture Anchor',
  },
  cardiopulmonary: {
    id: 'cardiopulmonary',
    label: 'Thoracic & Cardiopulmonary',
    systemName: 'Autonomic Heart, HRV & Respiratory',
    cameraFocus: { position: [0.95, 1.32, 1.65], target: [0, 1.24, 0] },
    healthyGuidance:
      'Oura Ring HRV, resting heart rate, and cabin O2/CO2 exchange show strong autonomic recovery.',
    whatHappensInSpace:
      'Without hydrostatic pressure gradients, central blood volume shifts transiently and cardiac muscle can decondition over months without daily aerobic load; elevated cabin CO2 also suppresses HRV.',
    nasaCountermeasures: [
      'Complete 30-min CEVIS Cycle Ergometer or T2 Treadmill session (Zone 2 + 4x4 intervals).',
      'Verify cabin scrubber status if Oura RHR climbs >5 bpm above baseline.',
      'Run 10-min paced resonance breathing (5.5s inhale / 5.5s exhale) to elevate vagal HRV.',
    ],
    sorenessActions: [
      'Hold high-intensity Zone-5 intervals and monitor ECG/Oura chest-strap waveform.',
      'Check hydration and potassium/magnesium electrolyte replenishment.',
      'Notify Earth Flight Surgeon immediately if chest tightness persists >10 minutes.',
    ],
    blueprintLongevityPairing:
      'Blueprint Cardiovascular Core: Zone-2 aerobic conditioning, CoQ10/Ubiquinol, Aged Garlic, and early evening meal cutoff to minimize nocturnal RHR.',
    hardwareReference: 'Oura Ring Gen 4 · CEVIS Ergometer · CDRA CO2 Scrubber',
  },
  abdominal_metabolic: {
    id: 'abdominal_metabolic',
    label: 'Abdominal & Metabolic Core',
    systemName: 'GI Motility, Microbiome & Cellular Longevity',
    cameraFocus: { position: [0.95, 1.08, 1.65], target: [0, 1.0, 0] },
    healthyGuidance:
      'Metabolic timing, core skin temperature delta, and digestive motility are aligned with Blueprint targets.',
    whatHappensInSpace:
      'Microgravity alters gastrointestinal transit time, fluid balance, and radiation-induced oxidative stress in rapidly dividing mucosal tissues.',
    nasaCountermeasures: [
      'Maintain strict fluid-electrolyte targets (2.5 L/day minimum via potable water dispenser).',
      'Prioritize prebiotic fiber and fermented/stabilized probiotic rations.',
      'Retreat to polyethylene-shielded storm shelter if solar particle flux exceeds 2.0 mSv/day.',
    ],
    sorenessActions: [
      'Shift to easily digestible liquid/pureed rations for the next 12 hours.',
      'Verify core temperature trend on Oura Ring for early infection or GI inflammation signals.',
      'Log abdominal discomfort duration in the daily Report Log.',
    ],
    blueprintLongevityPairing:
      'Blueprint Metabolic Stack: Early feeding cutoff, polyphenol-rich greens, NAD+ precursor, and astaxanthin radioprotective antioxidant support.',
    hardwareReference: 'Personal Radiation Dosimeter · Potable Water Bus · Oura Temp Sensor',
  },
  lumbar_pelvis: {
    id: 'lumbar_pelvis',
    label: 'Lumbar Spine & Hip Bone',
    systemName: 'Weight-Bearing Bone Density & Core Stability',
    cameraFocus: { position: [1.05, 0.92, 1.65], target: [0, 0.86, 0] },
    healthyGuidance:
      'Lumbar load cycles and hip bone-preservation protocols are on schedule.',
    whatHappensInSpace:
      'Femoral neck and lumbar vertebrae lose ~1.0–1.5% bone mineral density per month in microgravity due to absent ground-reaction forces, raising renal stone and fracture risk.',
    nasaCountermeasures: [
      'Prioritize ARED deadlifts and squats at 75–85% 1RM equivalent vacuum cylinder load.',
      'Verify Vitamin D3 (2000–4000 IU) and Calcium/Potassium citrate intake to prevent renal calculi.',
      'Conduct weekly ultrasonic bone-density telemetry check.',
    ],
    sorenessActions: [
      'Deload ARED spinal compression lifts by 30% for 48 hours and substitute supine leg presses.',
      'Perform gentle piriformis and hip-flexor microgravity stretches.',
      'Report radiating leg numbness or sharp lumbar spasm to Earth Command immediately.',
    ],
    blueprintLongevityPairing:
      'Blueprint Bone & Longevity Stack: Vitamin D3 + K2 (MK-7), Boron, Magnesium, and progressive ARED mechanical loading.',
    hardwareReference: 'ARED Vacuum Cylinders · Bone Densitometer',
  },
  upper_limbs: {
    id: 'upper_limbs',
    label: 'Upper Limbs & Shoulders',
    systemName: 'EVA Suit Mobility & Grip Neuromuscular',
    cameraFocus: { position: [1.35, 1.28, 1.85], target: [0, 1.18, 0] },
    healthyGuidance:
      'Upper extremity neuromuscular readiness and grip telemetry are nominal for station robotics and EVA.',
    whatHappensInSpace:
      'Astronauts rely heavily on arms and shoulders for spacecraft translation and pressurized EMU glove work, causing rotator cuff overuse and forearm tendonitis.',
    nasaCountermeasures: [
      'Perform eccentric rotator-cuff external rotation bands prior to suit-glove tasks.',
      'Alternate handrail translation grips to distribute wrist flexor load.',
      'Verify finger/wrist blood flow before and after Oura telemetry sync.',
    ],
    sorenessActions: [
      'Apply cold compress sleeve for 15 minutes and avoid high-torque wrench operations.',
      'Run wrist extensor and thoracic-opener mobility drills.',
      'Document affected side (left/right shoulder, elbow, or wrist) in the Report Log.',
    ],
    blueprintLongevityPairing:
      'Blueprint Joint Recovery: Creatine monohydrate 5g, Omega-3 anti-inflammatory dosing, and mobility pre-hab.',
    hardwareReference: 'ARED Cable Pull · EMU Glove Pressure Fit Check',
  },
  lower_limbs: {
    id: 'lower_limbs',
    label: 'Lower Limbs & Soleus',
    systemName: 'Anti-Gravity Musculature & Venous Return',
    cameraFocus: { position: [1.15, 0.55, 2.05], target: [0, 0.48, 0] },
    healthyGuidance:
      'Lower-body resistive volume and venous return metrics are holding steady against microgravity atrophy.',
    whatHappensInSpace:
      'Because legs no longer support body weight, slow-twitch soleus and quadriceps fibers atrophy rapidly, while lower-extremity veins lose tone—causing orthostatic intolerance on return.',
    nasaCountermeasures: [
      'Execute ARED single-leg calf raises and squats to recruit deep soleus fibers.',
      'Run 25-min T2 Treadmill with bungee harness at 75% body-weight vertical load.',
      'Use compression cuffs or LBNP prior to re-entry/descent phases.',
    ],
    sorenessActions: [
      'Switch from impact T2 running to low-impact CEVIS cycling for 24–48 hours.',
      'Perform ankle dorsiflexion and calf foam-roll compression release.',
      'Inspect calves for asymmetric swelling or warmth (DVT screening protocol).',
    ],
    blueprintLongevityPairing:
      'Blueprint Lower-Body Longevity: Progressive strength loading, 1.6g/kg protein distribution, Creatine, and electrolyte hydration.',
    hardwareReference: 'T2 Harness Treadmill · ARED Squat Rack · Venous Ultrasound',
  },
};
