export type AnatomicalZoneId =
  | 'cranial_ocular'
  | 'cervical_spine'
  | 'cardiopulmonary'
  | 'abdominal_metabolic'
  | 'lumbar_pelvis'
  | 'upper_limbs'
  | 'lower_limbs';

export type ZoneSeverity = 'nominal' | 'caution' | 'critical';

export type AstronautMood =
  | 'Focused'
  | 'Calm'
  | 'Elevated Strain'
  | 'Fatigued'
  | 'Recovering';

export type WorkspaceView = 'astronaut' | 'command';

export interface ZoneStatus {
  severity: ZoneSeverity;
  reason: string;
  sorenessReported?: boolean;
  sorenessScore?: number;
  updatedAtIso?: string;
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
  cabinO2Pct: number;
  cabinCo2MmHg: number;
  skinTempDeltaC: number;
  aredLoadPct: number;
}

export interface SpacecraftRecord {
  id: string;
  name: string;
  missionCode: string;
  orbitType: string;
  shieldRating: string;
  activeCrewCount: number;
  createdByUid: string;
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
}

export interface GeminiGuidanceResult {
  diagnosisSummary: string;
  physiologicalCause: string;
  nasaCountermeasures: string[];
  blueprintLongevityAction: string;
  escalationLevel: string;
}
