import { BLUEPRINT_HABITS, NASA_ZONE_PROTOCOLS } from '../data/nasaProtocols';
import {
  AnatomicalZoneId,
  AstronautMood,
  AstronautRecord,
  AstronautTelemetry,
  BackendBodyPartDetail,
  BackendBodyPartId,
  BackendColorStatus,
  BackendConditionMatch,
  DailyChecklistRecord,
  MedicalReportRecord,
  ReportCategory,
  SpacecraftRecord,
  ZoneSeverity,
  ZoneStatus,
} from '../types/halo';
import {
  fetchAstronautMirror,
  fetchAstronautStatus,
  fetchFleet,
  postIngestReadings,
  postResetDemo,
  RawAstronautMirrorPayload,
  RawAstronautStatusPayload,
  RawBodyPartPayload,
  RawChecklistRow,
  RawFleetSpacecraftSummary,
  RawReportLogRow,
} from './backendApi';

// ============================================================================
// 1. STATUS COLOR <-> SEVERITY MAPPINGS (BIDIRECTIONAL)
// ============================================================================

export function mapBackendColorToSeverity(
  color: BackendColorStatus | string | null | undefined
): ZoneSeverity {
  if (color === 'red') return 'critical';
  if (color === 'yellow') return 'caution';
  return 'nominal';
}

export function mapSeverityToBackendColor(severity: ZoneSeverity): BackendColorStatus {
  if (severity === 'critical') return 'red';
  if (severity === 'caution') return 'yellow';
  return 'green';
}

export function mapSorenessSeverityToLevel(
  severity: 'caution' | 'critical' | 'nominal'
): number {
  if (severity === 'critical') return 8;
  if (severity === 'caution') return 5;
  return 0;
}

export function mapSorenessLevelToSeverity(level: number): ZoneSeverity {
  if (level >= 7) return 'critical';
  if (level >= 4) return 'caution';
  return 'nominal';
}

// ============================================================================
// 2. 16 BACKEND BODY PARTS <-> 7 FRONTEND ANATOMICAL ZONES
// ============================================================================

export const ZONE_TO_BODY_PARTS: Record<AnatomicalZoneId, BackendBodyPartId[]> = {
  cranial_ocular: ['head', 'brain', 'eyes'],
  cervical_spine: ['neck', 'spine'],
  cardiopulmonary: ['heart', 'lungs', 'chest'],
  abdominal_metabolic: ['abdomen'],
  lumbar_pelvis: ['lower_back', 'pelvis'],
  upper_limbs: ['left_shoulder', 'right_shoulder'],
  lower_limbs: ['legs', 'left_knee', 'right_knee'],
};

export const BODY_PART_TO_ZONE: Record<BackendBodyPartId, AnatomicalZoneId> = {
  head: 'cranial_ocular',
  brain: 'cranial_ocular',
  eyes: 'cranial_ocular',
  neck: 'cervical_spine',
  spine: 'cervical_spine',
  heart: 'cardiopulmonary',
  lungs: 'cardiopulmonary',
  chest: 'cardiopulmonary',
  abdomen: 'abdominal_metabolic',
  lower_back: 'lumbar_pelvis',
  pelvis: 'lumbar_pelvis',
  left_shoulder: 'upper_limbs',
  right_shoulder: 'upper_limbs',
  legs: 'lower_limbs',
  left_knee: 'lower_limbs',
  right_knee: 'lower_limbs',
};

const COLOR_RANK: Record<BackendColorStatus, number> = {
  green: 0,
  yellow: 1,
  red: 2,
};

const CONFIDENCE_RANK: Record<string, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

export function mergeBodyPartsIntoZones(
  bodyParts: RawBodyPartPayload[]
): Record<AnatomicalZoneId, ZoneStatus> {
  const partMap = new Map<BackendBodyPartId, RawBodyPartPayload>();
  for (const part of bodyParts || []) {
    if (part && part.id) {
      partMap.set(part.id, part);
    }
  }

  const result = {} as Record<AnatomicalZoneId, ZoneStatus>;
  const allZones = Object.keys(ZONE_TO_BODY_PARTS) as AnatomicalZoneId[];

  for (const zoneId of allZones) {
    const mappedPartIds = ZONE_TO_BODY_PARTS[zoneId];
    let worstColor: BackendColorStatus = 'green';
    const mergedReasons: string[] = [];
    const conditionMap = new Map<string, BackendConditionMatch>();
    const detailedParts: BackendBodyPartDetail[] = [];
    let worstPartAdvice: string | null = null;
    let worstPartRank = -1;
    let sorenessReported = false;
    let maxSorenessScore: number | undefined = undefined;

    for (const partId of mappedPartIds) {
      const rawPart = partMap.get(partId);
      const status: BackendColorStatus = rawPart?.status ?? 'green';
      const severity = mapBackendColorToSeverity(status);
      const reasons = Array.isArray(rawPart?.reasons) ? rawPart!.reasons : [];
      const primaryAdvice =
        rawPart?.primaryAdvice ||
        rawPart?.advice ||
        NASA_ZONE_PROTOCOLS[zoneId].healthyGuidance;
      const conditions = Array.isArray(rawPart?.conditions) ? rawPart!.conditions : [];

      detailedParts.push({
        id: partId,
        label: rawPart?.label ?? partId,
        status,
        severity,
        reasons,
        primaryAdvice,
        conditions,
      });

      if (COLOR_RANK[status] > COLOR_RANK[worstColor]) {
        worstColor = status;
      }

      if (COLOR_RANK[status] > worstPartRank && status !== 'green') {
        worstPartRank = COLOR_RANK[status];
        worstPartAdvice = primaryAdvice;
      }

      for (const r of reasons) {
        if (typeof r === 'string' && r.trim()) {
          const cleanR = r.trim();
          if (!mergedReasons.includes(cleanR)) {
            mergedReasons.push(cleanR);
          }
          if (cleanR.toLowerCase().includes('manual soreness')) {
            sorenessReported = true;
            const matchNum = cleanR.match(/manual soreness[^0-9]*(\d+(?:\.\d+)?)/i);
            if (matchNum) {
              const parsed = Number(matchNum[1]);
              if (!Number.isNaN(parsed)) {
                maxSorenessScore =
                  maxSorenessScore === undefined ? parsed : Math.max(maxSorenessScore, parsed);
              }
            }
          }
        }
      }

      for (const cond of conditions) {
        if (cond && cond.conditionId && !conditionMap.has(cond.conditionId)) {
          conditionMap.set(cond.conditionId, cond);
        }
      }
    }

    const sortedConditions = Array.from(conditionMap.values()).sort((a, b) => {
      const sevDiff =
        (COLOR_RANK[b.severity as BackendColorStatus] || 0) -
        (COLOR_RANK[a.severity as BackendColorStatus] || 0);
      if (sevDiff !== 0) return sevDiff;
      return (CONFIDENCE_RANK[b.confidence] || 0) - (CONFIDENCE_RANK[a.confidence] || 0);
    });

    const topConditionAdvice =
      sortedConditions.length > 0 && Array.isArray(sortedConditions[0].guidanceSteps)
        ? sortedConditions[0].guidanceSteps.join(' ')
        : null;

    const finalSeverity = mapBackendColorToSeverity(worstColor);
    const finalReason =
      mergedReasons.length > 0
        ? mergedReasons.join(' · ')
        : NASA_ZONE_PROTOCOLS[zoneId].healthyGuidance;
    const finalAdvice =
      topConditionAdvice ||
      worstPartAdvice ||
      detailedParts[0]?.primaryAdvice ||
      NASA_ZONE_PROTOCOLS[zoneId].healthyGuidance;

    result[zoneId] = {
      severity: finalSeverity,
      reason: finalReason,
      sorenessReported,
      sorenessScore: maxSorenessScore,
      primaryAdvice: finalAdvice,
      conditions: sortedConditions,
      parts: detailedParts,
    };
  }

  return result;
}

// ============================================================================
// 3. MOOD WORD <-> NUMERIC (1-10) MAPPINGS (GUARANTEED ROUND TRIP)
// ============================================================================

const MOOD_TO_NUMBER: Record<AstronautMood, number> = {
  Focused: 9,
  Calm: 8,
  Recovering: 7,
  Fatigued: 5,
  'Elevated Strain': 3,
};

export function mapMoodToNumber(mood: AstronautMood | string): number {
  if (mood in MOOD_TO_NUMBER) {
    return MOOD_TO_NUMBER[mood as AstronautMood];
  }
  return 8;
}

export function mapNumberToMood(score: number | null | undefined): AstronautMood {
  if (score === null || score === undefined || Number.isNaN(Number(score))) {
    return 'Calm';
  }
  const n = Math.round(Number(score));
  if (n >= 9) return 'Focused';
  if (n === 8) return 'Calm';
  if (n === 7) return 'Recovering';
  if (n >= 4) return 'Fatigued';
  return 'Elevated Strain';
}

// ============================================================================
// 4. NUMERIC IDS <-> STRING IDS
// ============================================================================

const LEGACY_ASTRONAUT_ID_MAP: Record<string, number> = {
  'ast-elena-vance': 1,
  'ast-marcus-chen': 2,
  'ast-aria-patel': 3,
  'ast-tomas-lindqvist': 4,
  'ast-soren-miller': 5,
  'ast-naomi-takahashi': 6,
  'ast-devon-brooks': 7,
  'ast-maya-kowalski': 8,
};

export function mapIdToString(id: number | string): string {
  return String(id).trim();
}

export function mapIdToNumber(id: string | number): number {
  if (typeof id === 'number' && Number.isInteger(id)) return id;
  const trimmed = String(id).trim();
  if (trimmed in LEGACY_ASTRONAUT_ID_MAP) {
    return LEGACY_ASTRONAUT_ID_MAP[trimmed];
  }
  const parsed = Number(trimmed);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

// ============================================================================
// 5. REPORT LOG PARSER & HONEST CATEGORY / STATUS MAPPING
// ============================================================================

const ORDERED_BODY_PARTS_FOR_MATCH: BackendBodyPartId[] = [
  'left_shoulder',
  'right_shoulder',
  'left_knee',
  'right_knee',
  'lower_back',
  'abdomen',
  'pelvis',
  'spine',
  'chest',
  'lungs',
  'heart',
  'brain',
  'eyes',
  'neck',
  'head',
  'legs',
];

export function parseZoneFromReportMessage(message: unknown): AnatomicalZoneId | 'all' {
  if (typeof message !== 'string' || !message.trim()) {
    return 'all';
  }
  const lower = message.toLowerCase();

  // 1. Check explicit zone IDs first
  const zoneIds = Object.keys(ZONE_TO_BODY_PARTS) as AnatomicalZoneId[];
  for (const zId of zoneIds) {
    if (lower.includes(zId)) {
      return zId;
    }
  }

  // 2. Check the 16 backend body-part IDs
  for (const partId of ORDERED_BODY_PARTS_FOR_MATCH) {
    const regex = new RegExp(`\\b${partId}\\b`, 'i');
    if (regex.test(lower)) {
      return BODY_PART_TO_ZONE[partId];
    }
  }

  return 'all';
}

/**
 * Honest mapping from backend report_log rows to MedicalReportRecord:
 * - 'problem_active'     -> category: 'anomaly_detected',  status: 'open'
 * - 'problem_resolved'   -> category: 'anomaly_resolved',  status: 'resolved'
 * - 'checklist_complete' -> category: 'checklist_update',  status: 'logged'
 * - 'note':
 *    * Starts with 'Earth directive:'       -> category: 'command_directive', status: 'open'
 *    * Starts with 'Manual soreness logged' -> category: 'soreness_report',   status: 'open' (or 'resolved' if 0/10)
 *    * Symptom check, ACTIS test, EVA log   -> category: 'anomaly_detected' (or 'checklist_update' for routine EVA log without symptoms),
 *                                              status: 'logged', and title = exact message text (NEVER 'soreness_report')
 */
export function mapBackendReportToRecord(
  row: RawReportLogRow,
  astronautName = 'Crew Member'
): MedicalReportRecord {
  const msg = typeof row?.message === 'string' ? row.message.trim() : '';
  const zoneId = parseZoneFromReportMessage(msg);
  const parsedTs = row?.timestamp ? Date.parse(row.timestamp) : NaN;
  const createdAtMs = Number.isNaN(parsedTs) ? Date.now() : parsedTs;

  let category: ReportCategory = 'checklist_update';
  let status: MedicalReportRecord['status'] = 'logged';
  let authorName = astronautName;
  let title = msg || ' Telemetry Log Entry';
  let detail = msg;

  if (row?.type === 'problem_active') {
    category = 'anomaly_detected';
    status = 'open';
    authorName = 'ASTRO-VITAL Health Engine';
    const colonIdx = msg.indexOf(':');
    if (colonIdx > 0) {
      title = msg.slice(0, colonIdx).trim();
      detail = msg.slice(colonIdx + 1).trim() || msg;
    }
  } else if (row?.type === 'problem_resolved') {
    category = 'anomaly_resolved';
    status = 'resolved';
    authorName = 'ASTRO-VITAL Health Engine';
    title = msg;
  } else if (row?.type === 'checklist_complete') {
    category = 'checklist_update';
    status = 'logged';
    authorName = astronautName;
    title = 'Daily Check-In Completed';
    detail = msg;
  } else if (row?.type === 'note') {
    if (/^earth directive:/i.test(msg)) {
      category = 'command_directive';
      status = 'open';
      authorName = 'Earth Flight Surgeon';
      const cleaned = msg.replace(/^earth directive:\s*(?:\([a-z_]+\)\s*)?/i, '');
      const dashIdx = cleaned.indexOf('—');
      if (dashIdx > 0) {
        title = `Earth Directive: ${cleaned.slice(0, dashIdx).trim()}`;
        detail = cleaned.slice(dashIdx + 1).trim() || msg;
      } else {
        title = cleaned || msg;
        detail = msg;
      }
    } else if (/^manual soreness logged/i.test(msg)) {
      category = 'soreness_report';
      status = /\(0\/10\)/.test(msg) ? 'resolved' : 'open';
      authorName = astronautName;
      title = msg;
      detail = msg;
    } else {
      // Symptom check, ACTIS D-dimer blood test, EVA event, or radiation shelter note:
      // Never label these 'soreness_report'. Use 'anomaly_detected' (or 'checklist_update' for a plain EVA log)
      // and keep the real message text as the title.
      const isPlainEvaLog = /logged eva event/i.test(msg) && !/symptom|pain|dcs/i.test(msg);
      category = isPlainEvaLog ? 'checklist_update' : 'anomaly_detected';
      status = 'logged';
      authorName = astronautName;
      title = msg;
      detail = msg;
    }
  }

  return {
    id: mapIdToString(row?.id ?? `${createdAtMs}`),
    astronautId: mapIdToString(row?.astronaut_id ?? 1),
    authorUid: 'backend',
    authorName,
    category,
    zoneId,
    title,
    detail,
    status,
    createdAtMs,
    backendType: row?.type,
  };
}

// ============================================================================
// 6. HONEST TELEMETRY, CHECKLIST & RECORD MAPPERS
// ============================================================================

function round(val: number, decimals = 1): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

export function mapBackendVitalsToTelemetry(
  statusPayload: RawAstronautStatusPayload
): AstronautTelemetry {
  const v = statusPayload?.vitals ?? {};
  const todayChecklist = statusPayload?.todayChecklist ?? null;

  const rhr = v.resting_heart_rate?.value ?? 0;
  const hrv = v.hrv?.value ?? 0;
  const sleepEff = v.sleep_efficiency?.value ?? 0;
  const sleepDur = v.sleep_duration?.value ?? 0;
  const deepPct = v.deep_sleep_pct?.value ?? 0;
  const remPct = v.rem_sleep_pct?.value ?? 0;
  const deepRemHours =
    sleepDur > 0 ? round((sleepDur * (deepPct + remPct)) / 100, 1) : 0;

  const radDaily = v.daily_radiation_dose_rate?.value ?? 0;
  const radCum = v.cumulative_radiation_dose?.value ?? 0;
  const cabinCo2 = v.cabin_co2?.value ?? 0;
  const bodyTemp = v.body_temperature?.value ?? null;
  const spo2 = v.spo2?.value ?? null;
  const dDimer = v.d_dimer?.value ?? null;

  const exMin =
    todayChecklist && typeof todayChecklist.exercise_minutes === 'number'
      ? todayChecklist.exercise_minutes
      : null;
  const fluidL =
    todayChecklist && typeof todayChecklist.fluid_intake_l === 'number'
      ? todayChecklist.fluid_intake_l
      : null;

  // Derived honestly from exercise_minutes (60 min target = 100%)
  const exerciseGoalPct =
    exMin !== null ? Math.min(100, Math.max(0, Math.round((exMin / 60) * 100))) : 0;

  return {
    heartRateBpm: rhr,
    restingHrBpm: rhr,
    hrvMs: hrv,
    sleepScore: sleepEff,
    deepRemHours,
    readinessScore: statusPayload?.healthScore?.score ?? 0,
    radiationDailyMsv: radDaily,
    radiationCumulativeMsv: radCum,
    // Backend does NOT measure cabin O2 — keep strictly null ("N/A" in UI) and never use SpO2
    cabinO2Pct: null,
    cabinCo2MmHg: cabinCo2,
    skinTempDeltaC: bodyTemp !== null ? round(bodyTemp - 36.8, 2) : 0,
    aredLoadPct: exerciseGoalPct,
    spo2Pct: spo2,
    bodyTempC: bodyTemp,
    sleepDurationHours: sleepDur,
    deepSleepPct: deepPct,
    remSleepPct: remPct,
    exerciseMinutes: exMin,
    fluidIntakeL: fluidL,
    dDimerNgMl: dDimer,
  };
}

export function mapFleetSpacecraftToRecord(
  sc: RawFleetSpacecraftSummary
): SpacecraftRecord {
  const idStr = mapIdToString(sc.id);
  const loggedInToday =
    typeof sc.loggedInToday === 'number'
      ? sc.loggedInToday
      : typeof sc.loggedInCount === 'number'
        ? sc.loggedInCount
        : 0;
  return {
    id: idStr,
    name: sc.name,
    missionCode: `SC-0${sc.id}`,
    orbitType: 'N/A',
    shieldRating: 'N/A',
    activeCrewCount: sc.crewCount,
    createdByUid: 'backend',
    missionStartDate: sc.missionStartDate,
    loggedInToday,
    averageScore: typeof sc.averageScore === 'number' ? sc.averageScore : undefined,
    activeAlertCounts: sc.activeAlertCounts ?? { yellow: 0, red: 0, total: 0 },
    spacecraftConditions: sc.spacecraftConditions ?? [],
  };
}

const ASTRONAUT_ROLES: Record<number, string> = {
  1: 'Mission Commander · Artemis IV',
  2: 'Flight Medical Officer · Artemis IV',
  3: 'Radiation & EVA Specialist · Artemis IV',
  4: 'Spacecraft Pilot · Artemis IV',
  5: 'Mission Commander · Orion Transit',
  6: 'EVA Systems Engineer · Orion Transit',
  7: 'Payload & Exercise Specialist · Orion Transit',
  8: 'Environmental & Mission Specialist · Orion Transit',
};

export function mapMirrorToAstronautRecord(
  mirror: RawAstronautMirrorPayload,
  ownerUid = 'demo-operator'
): AstronautRecord {
  const status = mirror.status;
  const astroIdNum = status.astronaut.id;
  const astroIdStr = mapIdToString(astroIdNum);
  const todayChecklist = status.todayChecklist ?? null;

  const zoneStatuses = mergeBodyPartsIntoZones(mirror.bodyParts || []);
  const telemetry = mapBackendVitalsToTelemetry(status);

  const mood: AstronautMood = todayChecklist
    ? mapNumberToMood(todayChecklist.mood)
    : 'Calm';
  const fatigue =
    todayChecklist && typeof todayChecklist.fatigue === 'number'
      ? todayChecklist.fatigue
      : 3;
  const stress =
    todayChecklist && typeof todayChecklist.stress === 'number'
      ? todayChecklist.stress
      : 3;

  const detailedBodyParts: BackendBodyPartDetail[] = (mirror.bodyParts || []).map((bp) => ({
    id: bp.id,
    label: bp.label,
    status: bp.status,
    severity: mapBackendColorToSeverity(bp.status),
    reasons: Array.isArray(bp.reasons) ? bp.reasons : [],
    primaryAdvice: bp.primaryAdvice || bp.advice || '',
    conditions: Array.isArray(bp.conditions) ? bp.conditions : [],
  }));

  const latestRecentDate =
    mirror.checklistProgress?.recentEntries?.[0]?.date ??
    (todayChecklist ? todayChecklist.date : '');

  return {
    id: astroIdStr,
    astronautCode: status.astronaut.ringId || `AST-0${astroIdNum}`,
    name: status.astronaut.name,
    role: ASTRONAUT_ROLES[astroIdNum] || `Crew Specialist · ${status.astronaut.spacecraftName}`,
    spacecraftId: mapIdToString(status.astronaut.spacecraftId),
    ownerUid,
    loggedInToday: Boolean(status.checklistDoneToday),
    lastCheckInDate: latestRecentDate,
    healthScore: status.healthScore.score,
    mood,
    fatigue,
    stress,
    telemetry,
    zoneStatuses,
    uncappedScore: status.healthScore.uncappedScore,
    diagnosisPenalty: status.healthScore.diagnosisPenalty,
    capApplied: status.healthScore.capApplied,
    scoreConfidence: status.healthScore.confidence,
    missionDay: status.mission.missionDay,
    elapsedTime: status.mission.elapsedTime,
    currentUtcDate: status.mission.currentUtcDate,
    activeAlertsCount: status.activeAlertsCount,
    bodyParts: detailedBodyParts,
  };
}

export function mapChecklistRowToRecord(
  astronautId: string | number,
  row: RawChecklistRow | null | undefined,
  savedHabits: Record<string, boolean> = {},
  sorenessNote = ''
): DailyChecklistRecord | null {
  if (!row) {
    return null;
  }

  const astIdStr = mapIdToString(astronautId);
  const exMin = typeof row.exercise_minutes === 'number' ? row.exercise_minutes : null;
  const fluidL = typeof row.fluid_intake_l === 'number' ? row.fluid_intake_l : null;

  // Merge any locally stored habits with honest defaults derived from exercise/fluid
  const defaultHabits: Record<string, boolean> = {
    supplements_stack: true,
    metabolic_window: fluidL !== null ? fluidL >= 2.0 : false,
    ared_resistance: exMin !== null ? exMin >= 45 : false,
    zone2_cardio: exMin !== null ? exMin >= 60 : false,
    radiation_mitigation: true,
    circadian_winddown: row.fatigue <= 5,
    sleep_recovery_stack: row.stress <= 5,
    ...savedHabits,
  };

  const completedCount = BLUEPRINT_HABITS.filter((h) => Boolean(defaultHabits[h.id])).length;

  return {
    astronautId: astIdStr,
    dateKey: row.date,
    ownerUid: 'demo-operator',
    mood: mapNumberToMood(row.mood),
    fatigue: row.fatigue,
    stress: row.stress,
    sorenessNote,
    habits: defaultHabits,
    completedCount,
    totalCount: BLUEPRINT_HABITS.length,
    exerciseMinutes: exMin,
    fluidIntakeL: fluidL,
  };
}

export type SimulationScenarioType =
  | 'cabin_co2_rise'
  | 'sans_fluid'
  | 'solar_spike'
  | 'cardio_strain'
  | 'restore_nominal';

export async function runSimulationScenario(
  astronautId: string | number,
  scenario: SimulationScenarioType,
  customFetch?: typeof fetch
): Promise<{
  scenario: SimulationScenarioType;
  ingestedCount: number;
  resetDemo: boolean;
}> {
  if (scenario === 'restore_nominal') {
    await postResetDemo(customFetch);
    return {
      scenario,
      ingestedCount: 0,
      resetDemo: true,
    };
  }

  const numId = mapIdToNumber(astronautId);
  const status = await fetchAstronautStatus(numId, customFetch);
  const v = status.vitals || {};

  const currentRhr =
    typeof v.resting_heart_rate?.value === 'number' ? v.resting_heart_rate.value : 62;
  const currentHrv = typeof v.hrv?.value === 'number' ? v.hrv.value : 68;
  const currentSpo2 = typeof v.spo2?.value === 'number' ? v.spo2.value : 98;
  const currentBodyTemp =
    typeof v.body_temperature?.value === 'number' ? v.body_temperature.value : 36.8;
  const currentDailyRad =
    typeof v.daily_radiation_dose_rate?.value === 'number'
      ? v.daily_radiation_dose_rate.value
      : 0.42;
  const currentCumRad =
    typeof v.cumulative_radiation_dose?.value === 'number'
      ? v.cumulative_radiation_dose.value
      : 18.5;
  const currentCabinCo2 =
    typeof v.cabin_co2?.value === 'number' ? v.cabin_co2.value : 2.4;

  let targetRhr = currentRhr;
  let targetHrv = currentHrv;
  const targetSpo2 = currentSpo2;
  const targetBodyTemp = currentBodyTemp;
  let targetDailyRad = currentDailyRad;
  let targetCumRad = currentCumRad;
  let targetCabinCo2 = currentCabinCo2;

  if (scenario === 'cabin_co2_rise' || scenario === 'sans_fluid') {
    targetCabinCo2 = 4.35;
  } else if (scenario === 'solar_spike') {
    targetDailyRad = 2.85;
    targetCumRad = round(currentCumRad + 2.85, 2);
    targetHrv = 38;
  } else if (scenario === 'cardio_strain') {
    targetRhr = 104;
    targetHrv = 26;
  }

  const latestIso = status.mission?.latestRingTimestamp || status.mission?.currentUtcDate;
  const baseMs = latestIso && !Number.isNaN(Date.parse(latestIso)) ? Date.parse(latestIso) : Date.now();
  const anchorMs = baseMs + 1000;

  const readings: Array<{ timestamp: string; metric: string; value: number }> = [];
  for (let i = 1; i <= 12; i++) {
    const tsIso = new Date(anchorMs + i * 2 * 3600 * 1000).toISOString();
    readings.push(
      { timestamp: tsIso, metric: 'resting_heart_rate', value: targetRhr },
      { timestamp: tsIso, metric: 'hrv', value: targetHrv },
      { timestamp: tsIso, metric: 'spo2', value: targetSpo2 },
      { timestamp: tsIso, metric: 'body_temperature', value: targetBodyTemp },
      { timestamp: tsIso, metric: 'daily_radiation_dose_rate', value: targetDailyRad },
      { timestamp: tsIso, metric: 'cumulative_radiation_dose', value: targetCumRad },
      { timestamp: tsIso, metric: 'cabin_co2', value: targetCabinCo2 }
    );
  }

  const res = await postIngestReadings(
    {
      astronaut_id: numId,
      source: 'simulation',
      readings,
    },
    customFetch
  );

  return {
    scenario,
    ingestedCount: res.ingestedCount,
    resetDemo: false,
  };
}

// ============================================================================
// 7. POLLING HELPER (5-SECOND INTERVAL, AUTO-CLEANUP ON UNMOUNT)
// ============================================================================

export function createPoller(
  task: () => Promise<void>,
  intervalMs = 5000,
  onError?: (err: Error) => void
): () => void {
  let stopped = false;
  let inFlight = false;
  let timerId: ReturnType<typeof setInterval> | null = null;

  const execute = async () => {
    if (stopped || inFlight) return;
    inFlight = true;
    try {
      await task();
    } catch (err) {
      if (!stopped && onError) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    } finally {
      inFlight = false;
    }
  };

  void execute();
  timerId = setInterval(() => {
    void execute();
  }, intervalMs);

  return () => {
    stopped = true;
    if (timerId !== null) {
      clearInterval(timerId);
      timerId = null;
    }
  };
}

export function pollSingleAstronaut(
  astronautId: string | number,
  onUpdate: (data: {
    astronaut: AstronautRecord;
    checklist: DailyChecklistRecord | null;
    reports: MedicalReportRecord[];
    rawMirror: RawAstronautMirrorPayload;
  }) => void,
  onError?: (err: Error) => void,
  intervalMs = 5000,
  customFetch?: typeof fetch
): () => void {
  const numId = mapIdToNumber(astronautId);
  return createPoller(
    async () => {
      const mirror = await fetchAstronautMirror(numId, customFetch);
      const astronaut = mapMirrorToAstronautRecord(mirror);
      const checklist = mapChecklistRowToRecord(
        astronaut.id,
        mirror.status.todayChecklist
      );
      const reports = (mirror.reports || []).map((r) =>
        mapBackendReportToRecord(r, astronaut.name)
      );
      onUpdate({ astronaut, checklist, reports, rawMirror: mirror });
    },
    intervalMs,
    onError
  );
}

export function pollFleetAndAstronauts(
  onUpdate: (data: {
    spacecrafts: SpacecraftRecord[];
    astronauts: AstronautRecord[];
    mirrorsByAstronautId: Record<string, RawAstronautMirrorPayload>;
  }) => void,
  onError?: (err: Error) => void,
  intervalMs = 5000,
  customFetch?: typeof fetch
): () => void {
  return createPoller(
    async () => {
      const fleet = await fetchFleet(customFetch);
      const spacecrafts = (fleet.spacecraft || []).map(mapFleetSpacecraftToRecord);
      const astronautIds = [1, 2, 3, 4, 5, 6, 7, 8];
      const mirrors = await Promise.all(
        astronautIds.map((id) => fetchAstronautMirror(id, customFetch))
      );

      const mirrorsByAstronautId: Record<string, RawAstronautMirrorPayload> = {};
      const astronauts = mirrors.map((m) => {
        const rec = mapMirrorToAstronautRecord(m);
        mirrorsByAstronautId[rec.id] = m;
        return rec;
      });

      onUpdate({ spacecrafts, astronauts, mirrorsByAstronautId });
    },
    intervalMs,
    onError
  );
}
