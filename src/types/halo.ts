export type AnatomicalZoneId =
  | 'cranial_ocular'
  | 'cervical_spine'
  | 'cardiopulmonary'
  | 'abdominal_metabolic'
  | 'lumbar_pelvis'
  | 'upper_limbs'
  | 'lower_limbs';

export type BackendBodyPartId =
  | 'head'
  | 'brain'
  | 'eyes'
  | 'neck'
  | 'heart'
  | 'lungs'
  | 'chest'
  | 'abdomen'
  | 'spine'
  | 'lower_back'
  | 'pelvis'
  | 'left_shoulder'
  | 'right_shoulder'
  | 'left_knee'
  | 'right_knee'
  | 'legs';

export type BackendColorStatus = 'green' | 'yellow' | 'red';

export type ZoneSeverity = 'nominal' | 'caution' | 'critical';

export type AstronautMood =
  | 'Focused'
  | 'Calm'
  | 'Elevated Strain'
  | 'Fatigued'
  | 'Recovering';

export type WorkspaceView = 'astronaut' | 'command';

export interface BackendConditionMatch {
  conditionId: string;
  name: string;
  severity: 'yellow' | 'red';
  stage: string;
  confidence: 'high' | 'medium' | 'low';
  evidenceLevel: 'general_nasa_hazard_page' | 'unsourced_pasted_document' | string;
  evidenceUsed: string[];
  evidenceMissing: string[];
  guidanceSteps: string[];
  flightSurgeonReference?: string;
  sourceUrl?: string;
  verify?: boolean;
}

export interface BackendBodyPartDetail {
  id: BackendBodyPartId;
  label: string;
  status: BackendColorStatus;
  severity: ZoneSeverity;
  reasons: string[];
  primaryAdvice: string;
  conditions: BackendConditionMatch[];
}

export interface ZoneStatus {
  severity: ZoneSeverity;
  reason: string;
  sorenessReported?: boolean;
  sorenessScore?: number;
  updatedAtIso?: string;
  primaryAdvice?: string;
  conditions?: BackendConditionMatch[];
  parts?: BackendBodyPartDetail[];
}

export interface AstronautTelemetry {
  heartRateBpm: number;
  hrvMs: number;
  restingHrBpm: number;
  sleepScore: number;
  deepRemHours: number;
  readinessScore: number;
  radiationDailyMsv: number;
  radiationCumulativeMsv: number;
  cabinO2Pct: number | null;
  cabinCo2MmHg: number;
  skinTempDeltaC: number;
  aredLoadPct: number;
  // Honest backend fields
  spo2Pct?: number | null;
  bodyTempC?: number | null;
  sleepDurationHours?: number | null;
  deepSleepPct?: number | null;
  remSleepPct?: number | null;
  exerciseMinutes?: number | null;
  fluidIntakeL?: number | null;
  dDimerNgMl?: number | null;
}

export interface SpacecraftRecord {
  id: string;
  name: string;
  missionCode: string;
  orbitType: string;
  shieldRating: string;
  activeCrewCount: number;
  createdByUid: string;
  missionStartDate?: string;
  loggedInToday?: number;
  averageScore?: number;
  activeAlertCounts?: {
    yellow: number;
    red: number;
    total: number;
  };
  spacecraftConditions?: BackendConditionMatch[];
}

export type VitalsOutcome = 'pending' | 'on_time' | 'delayed_1h' | 'late' | 'missed';

export interface VitalsTracking {
  targetTime: string;
  points: number;
  streak: number;
  bonusSteps: number;
  lastSubmissionDate: string;
  lastSubmissionTime: string;
  lastOutcome: VitalsOutcome;
  lastPointsDelta: number;
  lastPenaltyDate: string;
}

export interface AstronautRecord {
  id: string;
  astronautCode: string;
  name: string;
  role: string;
  spacecraftId: string;
  ownerUid: string;
  loggedInToday: boolean;
  lastCheckInDate: string;
  healthScore: number;
  mood: AstronautMood;
  fatigue: number;
  stress: number;
  telemetry: AstronautTelemetry;
  zoneStatuses: Record<AnatomicalZoneId, ZoneStatus>;
  vitalsTracking?: VitalsTracking;
  // Backend score & mission metadata
  uncappedScore?: number;
  diagnosisPenalty?: number;
  capApplied?: string | null;
  scoreConfidence?: number;
  missionDay?: number;
  elapsedTime?: string;
  currentUtcDate?: string;
  activeAlertsCount?: number;
  bodyParts?: BackendBodyPartDetail[];
}

export interface DailyChecklistRecord {
  astronautId: string;
  dateKey: string;
  ownerUid: string;
  mood: AstronautMood;
  fatigue: number;
  stress: number;
  sorenessNote: string;
  habits: Record<string, boolean>;
  completedCount: number;
  totalCount: number;
  exerciseMinutes?: number | null;
  fluidIntakeL?: number | null;
}

export type ReportCategory =
  | 'anomaly_detected'
  | 'anomaly_resolved'
  | 'checklist_update'
  | 'soreness_report'
  | 'command_directive';

export interface MedicalReportRecord {
  id: string;
  astronautId: string;
  authorUid: string;
  authorName: string;
  category: ReportCategory;
  zoneId: string;
  title: string;
  detail: string;
  status: 'open' | 'resolved' | 'logged';
  createdAtMs: number;
  backendType?: 'note' | 'problem_active' | 'problem_resolved' | 'checklist_complete';
}

export interface GeminiGuidanceResult {
  diagnosisSummary: string;
  physiologicalCause: string;
  nasaCountermeasures: string[];
  blueprintLongevityAction: string;
  escalationLevel: string;
}

export interface BackendConnectionState {
  status: 'connected' | 'unreachable';
  message: string | null;
  lastSuccessAtMs: number | null;
}
