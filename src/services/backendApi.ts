import {
  BackendBodyPartId,
  BackendColorStatus,
  BackendConditionMatch,
  BackendConnectionState,
} from '../types/halo';

// ============================================================================
// RAW BACKEND API PAYLOAD TYPES (matching docs/API.md)
// ============================================================================

export interface RawVitalMetric {
  value: number | null;
  unit: string;
  color: BackendColorStatus | 'missing';
  reason: string | null;
}

export interface RawChecklistRow {
  id?: number;
  astronaut_id?: number;
  date: string;
  mood: number;
  fatigue: number;
  stress: number;
  exercise_minutes: number | null;
  fluid_intake_l: number | null;
}

export interface RawAstronautStatusPayload {
  astronaut: {
    id: number;
    name: string;
    ringId: string;
    spacecraftId: number;
    spacecraftName: string;
  };
  mission: {
    missionStartDate: string;
    missionDay: number;
    elapsedTime: string;
    currentUtcDate: string;
    latestRingTimestamp?: string;
  };
  vitals: Record<string, RawVitalMetric>;
  healthScore: {
    score: number;
    uncappedScore: number;
    confidence: number;
    diagnosisPenalty: number;
    capApplied: string | null;
    components?: Record<string, unknown>;
  };
  checklistDoneToday: boolean;
  todayChecklist: RawChecklistRow | null;
  activeAlertsCount: number;
}

export interface RawBodyPartPayload {
  id: BackendBodyPartId;
  label: string;
  status: BackendColorStatus;
  reasons: string[];
  primaryAdvice: string;
  advice?: string;
  conditions: BackendConditionMatch[];
}

export interface RawReportLogRow {
  id: number;
  astronaut_id: number;
  timestamp: string;
  type: 'note' | 'problem_active' | 'problem_resolved' | 'checklist_complete';
  message: string;
}

export interface RawAstronautMirrorPayload {
  status: RawAstronautStatusPayload;
  bodyParts: RawBodyPartPayload[];
  reports: RawReportLogRow[];
  checklistProgress: {
    completedToday: boolean;
    todayEntry: RawChecklistRow | null;
    last7DaysCount: number;
    recentEntries: RawChecklistRow[];
  };
}

export interface RawFleetSpacecraftSummary {
  id: number;
  name: string;
  missionStartDate: string;
  missionDay?: number;
  crewCount: number;
  loggedInToday?: number;
  loggedInCount?: number;
  notLoggedInCount?: number;
  averageScore?: number;
  activeAlertCounts?: {
    yellow: number;
    red: number;
    total: number;
  };
  worstStatus?: BackendColorStatus;
  spacecraftConditions: BackendConditionMatch[];
}

export interface RawSpacecraftRosterItem {
  id: number;
  name: string;
  ringId: string;
  spacecraftId: number;
  loggedInToday: boolean;
  score: number;
  worstBodyPartStatus: BackendColorStatus;
}

export interface RawSpacecraftDetailPayload extends RawFleetSpacecraftSummary {
  crewRoster: RawSpacecraftRosterItem[];
}

export interface RawFleetPayload {
  totalSpacecraft: number;
  totalCrew?: number;
  totalLoggedInToday?: number;
  fleetAverageScore?: number;
  spacecraft: RawFleetSpacecraftSummary[];
}

export interface RawCrewMemberSummary {
  id: number;
  name: string;
  ringId: string;
  spacecraftId: number;
  spacecraftName?: string;
  loggedInToday: boolean;
  score: number;
  uncappedScore: number;
  diagnosisPenalty: number;
  capApplied: string | null;
  confidence: number;
  worstBodyPartColor: BackendColorStatus;
  activeAlertCount: number;
  matchedConditionsCount: number;
}

// ============================================================================
// ERROR & CONNECTION STATE MANAGEMENT
// ============================================================================

export class BackendApiError extends Error {
  status: number;
  isBackendUnreachable: boolean;

  constructor(message: string, status = 0, isBackendUnreachable = false) {
    super(message);
    this.name = 'BackendApiError';
    this.status = status;
    this.isBackendUnreachable = isBackendUnreachable;
  }
}

let connectionState: BackendConnectionState = {
  status: 'connected',
  message: null,
  lastSuccessAtMs: null,
};

const connectionListeners = new Set<(state: BackendConnectionState) => void>();

function updateConnectionState(next: BackendConnectionState) {
  connectionState = next;
  connectionListeners.forEach((listener) => listener(connectionState));
}

export function getBackendConnectionState(): BackendConnectionState {
  return connectionState;
}

export function subscribeBackendConnectionState(
  listener: (state: BackendConnectionState) => void
): () => void {
  connectionListeners.add(listener);
  listener(connectionState);
  return () => {
    connectionListeners.delete(listener);
  };
}

export function getApiBaseUrl(): string {
  const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
  const fromVite = metaEnv?.VITE_API_BASE_URL;
  const fromNode =
    typeof process !== 'undefined' && process.env ? process.env.VITE_API_BASE_URL : undefined;
  const raw = (fromVite ?? fromNode ?? '').trim();
  return raw.replace(/\/+$/, '');
}

// ============================================================================
// CORE FETCH CLIENT (UNWRAPS { ok, data })
// ============================================================================

export async function requestBackend<T>(
  path: string,
  options: RequestInit = {},
  customFetch: typeof fetch = fetch
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;

  let response: Response;
  try {
    response = await customFetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    const msg = `Backend unreachable: ${reason}`;
    updateConnectionState({
      status: 'unreachable',
      message: msg,
      lastSuccessAtMs: connectionState.lastSuccessAtMs,
    });
    throw new BackendApiError(msg, 0, true);
  }

  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    const isDown = response.status === 502 || response.status === 503 || response.status === 504;
    const msg = isDown
      ? `Backend unreachable (HTTP ${response.status})`
      : `Invalid JSON response from ${normalizedPath} (HTTP ${response.status})`;
    if (isDown) {
      updateConnectionState({
        status: 'unreachable',
        message: msg,
        lastSuccessAtMs: connectionState.lastSuccessAtMs,
      });
    }
    throw new BackendApiError(msg, response.status, isDown);
  }

  const envelope = parsed as { ok?: boolean; data?: T; error?: string; status?: string };

  // Special case for GET /api/health-check which returns { status: "ok" }
  if (normalizedPath === '/api/health-check' && response.ok && envelope.status === 'ok') {
    updateConnectionState({
      status: 'connected',
      message: null,
      lastSuccessAtMs: Date.now(),
    });
    return parsed as T;
  }

  if (!response.ok || envelope.ok === false) {
    const isDown = response.status === 502 || response.status === 503 || response.status === 504;
    const errMsg =
      envelope.error ||
      (isDown
        ? `Backend unreachable (HTTP ${response.status})`
        : `Request to ${normalizedPath} failed with HTTP ${response.status}`);
    if (isDown) {
      updateConnectionState({
        status: 'unreachable',
        message: errMsg,
        lastSuccessAtMs: connectionState.lastSuccessAtMs,
      });
    }
    throw new BackendApiError(errMsg, response.status, isDown);
  }

  updateConnectionState({
    status: 'connected',
    message: null,
    lastSuccessAtMs: Date.now(),
  });

  return envelope.data as T;
}

// ============================================================================
// TYPED ENDPOINT CALLS
// ============================================================================

export function fetchFleet(customFetch?: typeof fetch): Promise<RawFleetPayload> {
  return requestBackend<RawFleetPayload>('/api/fleet', {}, customFetch);
}

export function fetchSpacecraftDetail(
  spacecraftId: string | number,
  customFetch?: typeof fetch
): Promise<RawSpacecraftDetailPayload> {
  return requestBackend<RawSpacecraftDetailPayload>(
    `/api/spacecraft/${encodeURIComponent(String(spacecraftId))}`,
    {},
    customFetch
  );
}

export function fetchCrew(
  spacecraftId?: string | number,
  customFetch?: typeof fetch
): Promise<{ totalCrew: number; crew: RawCrewMemberSummary[] }> {
  const query = spacecraftId !== undefined ? `?spacecraftId=${encodeURIComponent(String(spacecraftId))}` : '';
  return requestBackend<{ totalCrew: number; crew: RawCrewMemberSummary[] }>(
    `/api/crew${query}`,
    {},
    customFetch
  );
}

export function fetchAstronautStatus(
  astronautId: string | number,
  customFetch?: typeof fetch
): Promise<RawAstronautStatusPayload> {
  return requestBackend<RawAstronautStatusPayload>(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/status`,
    {},
    customFetch
  );
}

export function fetchAstronautBodyParts(
  astronautId: string | number,
  customFetch?: typeof fetch
): Promise<{ astronautId: number; bodyParts: RawBodyPartPayload[] }> {
  return requestBackend<{ astronautId: number; bodyParts: RawBodyPartPayload[] }>(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/body-parts`,
    {},
    customFetch
  );
}

export function fetchAstronautReports(
  astronautId: string | number,
  limit = 50,
  customFetch?: typeof fetch
): Promise<{ astronautId: number; count: number; reports: RawReportLogRow[] }> {
  return requestBackend<{ astronautId: number; count: number; reports: RawReportLogRow[] }>(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/reports?limit=${limit}`,
    {},
    customFetch
  );
}

export function fetchAstronautMirror(
  astronautId: string | number,
  customFetch?: typeof fetch
): Promise<RawAstronautMirrorPayload> {
  return requestBackend<RawAstronautMirrorPayload>(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/mirror`,
    {},
    customFetch
  );
}

export function postAstronautChecklist(
  astronautId: string | number,
  payload: {
    mood: number;
    fatigue: number;
    stress: number;
    exercise_minutes?: number | null;
    fluid_intake_l?: number | null;
  },
  customFetch?: typeof fetch
): Promise<{
  loggedInToday: boolean;
  checklist: RawChecklistRow;
  healthScore: RawAstronautStatusPayload['healthScore'];
}> {
  return requestBackend(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/checklist`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    customFetch
  );
}

export function postBodyPartReport(
  astronautId: string | number,
  payload: {
    body_part_id: BackendBodyPartId;
    soreness_level: number;
    note?: string;
  },
  customFetch?: typeof fetch
): Promise<{
  astronautId: number;
  bodyPart: RawBodyPartPayload;
  healthScore: RawAstronautStatusPayload['healthScore'];
}> {
  return requestBackend(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/body-part-report`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    customFetch
  );
}

export function postAstronautDirective(
  astronautId: string | number,
  payload: {
    title: string;
    detail: string;
    zone_id?: string;
  },
  customFetch?: typeof fetch
): Promise<RawReportLogRow> {
  return requestBackend(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/directive`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    customFetch
  );
}

export function postIngestReadings(
  payload: {
    astronaut_id: number;
    source: 'ring' | 'spacecraft_sensor' | 'habitat_sensor' | 'simulation';
    readings: Array<{ timestamp: string; metric: string; value: number }>;
  },
  customFetch?: typeof fetch
): Promise<{
  astronautId: number;
  ingestedCount: number;
  healthScore: RawAstronautStatusPayload['healthScore'];
}> {
  return requestBackend(
    '/api/ingest',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    customFetch
  );
}

export function postResetDemo(
  customFetch?: typeof fetch
): Promise<{ reset: boolean; astronautsReset: number }> {
  return requestBackend(
    '/api/admin/reset-demo',
    {
      method: 'POST',
    },
    customFetch
  );
}

export function postAstronautSymptom(
  astronautId: string | number,
  payload: {
    symptom_key: string;
    severity: number;
    body_part_id?: BackendBodyPartId | null;
  },
  customFetch?: typeof fetch
): Promise<{
  astronautId: number;
  symptomLogged: {
    symptom_key: string;
    severity: number;
    body_part_id: BackendBodyPartId | null;
  };
  matchedConditions: BackendConditionMatch[];
  healthScore: RawAstronautStatusPayload['healthScore'];
}> {
  return requestBackend(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/symptoms`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    customFetch
  );
}

export function postAstronautActis(
  astronautId: string | number,
  payload: {
    d_dimer_ng_ml: number;
  },
  customFetch?: typeof fetch
): Promise<{
  astronautId: number;
  d_dimer_ng_ml: number;
  matchedConditions: BackendConditionMatch[];
  legsStatus: RawBodyPartPayload;
  healthScore: RawAstronautStatusPayload['healthScore'];
}> {
  return requestBackend(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/actis`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    customFetch
  );
}

export function postAstronautEva(
  astronautId: string | number,
  payload: {
    start_time: string;
    end_time: string;
  },
  customFetch?: typeof fetch
): Promise<{
  astronautId: number;
  eva: { start_time: string; end_time: string };
  healthScore: RawAstronautStatusPayload['healthScore'];
}> {
  return requestBackend(
    `/api/astronaut/${encodeURIComponent(String(astronautId))}/eva`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    customFetch
  );
}
