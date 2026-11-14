import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, isDemoModeEnabled, OperationType } from '../firebase';
import { BLUEPRINT_HABITS, NASA_ZONE_PROTOCOLS } from '../data/nasaProtocols';
import {
  buildNominalZones,
  buildSeedAstronauts,
  buildSeedSpacecrafts,
  getTodayDateKey,
} from '../data/seedFleet';
import {
  AnatomicalZoneId,
  AstronautMood,
  AstronautRecord,
  AstronautTelemetry,
  BackendBodyPartId,
  BackendConditionMatch,
  DailyChecklistRecord,
  MedicalReportRecord,
  SpacecraftRecord,
  VitalsOutcome,
  VitalsTracking,
  WorkspaceView,
  ZoneStatus,
} from '../types/halo';
import {
  applyDailyVitalsSubmission,
  applySimulatedMissedDay,
  applySimulatedNextDay,
  evaluateMissedDays,
  getOnTimeRewardForSteps,
  normalizeTargetTime,
  normalizeVitalsTracking,
} from '../utils/vitalsStreak';
import {
  createPoller,
  mapBackendReportToRecord,
  mapChecklistRowToRecord,
  mapFleetSpacecraftToRecord,
  mapIdToNumber,
  mapIdToString,
  mapMirrorToAstronautRecord,
  mapMoodToNumber,
  mapSorenessSeverityToLevel,
  runSimulationScenario,
  SimulationScenarioType,
  ZONE_TO_BODY_PARTS,
} from './backendAdapter';
import {
  fetchAstronautMirror,
  fetchFleet,
  postAstronautActis,
  postAstronautChecklist,
  postAstronautDirective,
  postAstronautEva,
  postAstronautSymptom,
  postBodyPartReport,
  RawAstronautMirrorPayload,
} from './backendApi';

// ============================================================================
// LOCAL STORAGE HELPERS FOR DEMO MODE (VITALS STREAK & HABITS — NO FIRESTORE)
// ============================================================================

const memoryStorageFallback = new Map<string, string>();

function readLocalStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // fallback to memory
  }
  return memoryStorageFallback.get(key) ?? null;
}

function writeLocalStorage(key: string, value: string): void {
  memoryStorageFallback.set(key, value);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage quota errors
  }
}

function getVitalsStorageKey(astronautId: string | number): string {
  return `halo_demo_vitals_${mapIdToString(astronautId)}`;
}

function getHabitsStorageKey(astronautId: string | number, dateKey: string): string {
  return `halo_demo_habits_${mapIdToString(astronautId)}_${dateKey}`;
}

export function getLocalVitalsTracking(astronautId: string | number): VitalsTracking {
  const raw = readLocalStorage(getVitalsStorageKey(astronautId));
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<VitalsTracking>;
      return sanitizeVitalsTracking(normalizeVitalsTracking(parsed));
    } catch {
      // ignore malformed JSON
    }
  }
  return sanitizeVitalsTracking(normalizeVitalsTracking(undefined));
}

export function saveLocalVitalsTracking(
  astronautId: string | number,
  tracking: VitalsTracking
): VitalsTracking {
  const clean = sanitizeVitalsTracking(tracking);
  writeLocalStorage(getVitalsStorageKey(astronautId), JSON.stringify(clean));
  return clean;
}

export function getLocalChecklistState(
  astronautId: string | number,
  dateKey: string
): { habits: Record<string, boolean>; sorenessNote: string } {
  const raw = readLocalStorage(getHabitsStorageKey(astronautId, dateKey));
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as {
        habits?: Record<string, boolean>;
        sorenessNote?: string;
      };
      return {
        habits: parsed.habits && typeof parsed.habits === 'object' ? parsed.habits : {},
        sorenessNote: typeof parsed.sorenessNote === 'string' ? parsed.sorenessNote : '',
      };
    } catch {
      // ignore
    }
  }
  return { habits: {}, sorenessNote: '' };
}

export function saveLocalChecklistState(
  astronautId: string | number,
  dateKey: string,
  state: { habits: Record<string, boolean>; sorenessNote: string }
): void {
  writeLocalStorage(getHabitsStorageKey(astronautId, dateKey), JSON.stringify(state));
}

// ============================================================================
// DEMO MODE LIVE CACHE & SUBSCRIPTION COORDINATOR
// ============================================================================

const demoSpacecraftsListeners = new Set<(items: SpacecraftRecord[]) => void>();
const demoAstronautsListeners = new Set<(items: AstronautRecord[]) => void>();
const demoChecklistListeners = new Map<string, Set<(item: DailyChecklistRecord | null) => void>>();
const demoReportsListeners = new Map<string, Set<(items: MedicalReportRecord[]) => void>>();

let cachedDemoSpacecrafts: SpacecraftRecord[] = [];
const cachedDemoMirrors = new Map<number, RawAstronautMirrorPayload>();

function buildAstronautWithLocalVitals(mirror: RawAstronautMirrorPayload): AstronautRecord {
  const base = mapMirrorToAstronautRecord(mirror, 'demo-operator');
  return {
    ...base,
    vitalsTracking: getLocalVitalsTracking(base.id),
  };
}

function buildChecklistWithLocalHabits(mirror: RawAstronautMirrorPayload): DailyChecklistRecord | null {
  const astIdStr = mapIdToString(mirror.status.astronaut.id);
  const row = mirror.status.todayChecklist;
  if (!row) return null;
  const local = getLocalChecklistState(astIdStr, row.date);
  return mapChecklistRowToRecord(astIdStr, row, local.habits, local.sorenessNote);
}

function notifyDemoAstronautsListeners() {
  const list: AstronautRecord[] = [];
  const sortedIds = Array.from(cachedDemoMirrors.keys()).sort((a, b) => a - b);
  for (const id of sortedIds) {
    const m = cachedDemoMirrors.get(id);
    if (m) {
      list.push(buildAstronautWithLocalVitals(m));
    }
  }
  demoAstronautsListeners.forEach((cb) => cb(list));
}

function notifyDemoMirrorListenersForAstronaut(mirror: RawAstronautMirrorPayload) {
  const astIdStr = mapIdToString(mirror.status.astronaut.id);
  const astroName = mirror.status.astronaut.name;

  const chkSet = demoChecklistListeners.get(astIdStr);
  if (chkSet && chkSet.size > 0) {
    const chkRecord = buildChecklistWithLocalHabits(mirror);
    chkSet.forEach((cb) => cb(chkRecord));
  }

  const repSet = demoReportsListeners.get(astIdStr);
  if (repSet && repSet.size > 0) {
    const reports = (mirror.reports || []).map((r) => mapBackendReportToRecord(r, astroName));
    repSet.forEach((cb) => cb(reports));
  }
}

export async function refreshDemoAstronaut(astronautId: string | number): Promise<void> {
  if (!isDemoModeEnabled()) return;
  const numId = mapIdToNumber(astronautId);
  const mirror = await fetchAstronautMirror(numId);
  cachedDemoMirrors.set(numId, mirror);
  notifyDemoAstronautsListeners();
  notifyDemoMirrorListenersForAstronaut(mirror);
}

export async function refreshAllDemoData(): Promise<void> {
  if (!isDemoModeEnabled()) return;
  const [fleet, ...mirrors] = await Promise.all([
    fetchFleet(),
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((id) => fetchAstronautMirror(id)),
  ]);
  cachedDemoSpacecrafts = (fleet.spacecraft || []).map(mapFleetSpacecraftToRecord);
  demoSpacecraftsListeners.forEach((cb) => cb(cachedDemoSpacecrafts));

  for (const m of mirrors) {
    cachedDemoMirrors.set(m.status.astronaut.id, m);
    notifyDemoMirrorListenersForAstronaut(m);
  }
  notifyDemoAstronautsListeners();
}

// ============================================================================
// SHARED VALIDATION & LEGACY FIRESTORE SCORE HELPER
// ============================================================================

function sanitizeVitalsTracking(vt: VitalsTracking): VitalsTracking {
  const validOutcomes: VitalsOutcome[] = ['pending', 'on_time', 'delayed_1h', 'late', 'missed'];
  return {
    targetTime: normalizeTargetTime(vt.targetTime),
    points: clampInt(vt.points, -10000, 1000000),
    streak: clampInt(vt.streak, 0, 10000),
    bonusSteps: clampInt(vt.bonusSteps, 0, 5),
    lastSubmissionDate: clampString(vt.lastSubmissionDate || '', 16),
    lastSubmissionTime: clampString(vt.lastSubmissionTime || '', 16),
    lastOutcome: validOutcomes.includes(vt.lastOutcome) ? vt.lastOutcome : 'pending',
    lastPointsDelta: clampInt(vt.lastPointsDelta, -10, 30),
    lastPenaltyDate: clampString(vt.lastPenaltyDate || '', 16),
  };
}

function clampString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function computeHealthScore(
  telemetry: AstronautTelemetry,
  zoneStatuses: Record<AnatomicalZoneId, ZoneStatus>,
  habits: Record<string, boolean>,
  fatigue: number,
  stress: number
): number {
  const sleepComponent = telemetry.sleepScore * 0.25;
  const readinessComponent = telemetry.readinessScore * 0.22;
  const hrvScore = Math.min(100, Math.max(30, telemetry.hrvMs * 1.15));
  const hrvComponent = hrvScore * 0.18;

  const totalHabits = BLUEPRINT_HABITS.length;
  const completed = BLUEPRINT_HABITS.filter((h) => Boolean(habits[h.id])).length;
  const checklistComponent = (completed / totalHabits) * 100 * 0.2;

  const radPenalty = telemetry.radiationDailyMsv > 1.8 ? 10 : telemetry.radiationDailyMsv > 1.0 ? 3 : 0;
  const stressPenalty = Math.max(0, (fatigue + stress - 6) * 1.1);

  let zonePenalty = 0;
  Object.values(zoneStatuses).forEach((z) => {
    if (z.severity === 'critical') zonePenalty += 14;
    else if (z.severity === 'caution') zonePenalty += 6;
  });

  const wellnessBase = 15;
  const raw =
    sleepComponent +
    readinessComponent +
    hrvComponent +
    checklistComponent +
    wellnessBase -
    radPenalty -
    stressPenalty -
    zonePenalty;

  return clampInt(raw, 25, 99);
}

export const ADMIN_EMAIL = 'af136965@gmail.com';
export const ADMIN_EMAILS = ['af136965@gmail.com', 'aya.elshammy@gmail.com'] as const;

export async function ensureUserAndFleetSeeded(user: User): Promise<{
  activeAstronautId: string;
  ownedAstronautId: string | null;
  preferredView: WorkspaceView;
  isAdmin: boolean;
}> {
  if (isDemoModeEnabled()) {
    return {
      activeAstronautId: '1',
      ownedAstronautId: '1',
      preferredView: 'astronaut',
      isAdmin: true,
    };
  }

  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const adminRef = doc(db, 'admins', user.uid);
  const today = getTodayDateKey();

  const normalizedEmail = (user.email || '').trim().toLowerCase();
  const safeEmail = clampString(user.email || normalizedEmail || ADMIN_EMAIL, 200) || ADMIN_EMAIL;
  const safeDisplayName = clampString(user.displayName || '', 100) || 'Astronaut Operator';
  let isAdmin = (ADMIN_EMAILS as readonly string[]).includes(normalizedEmail);

  if (isAdmin) {
    try {
      const adminSnap = await getDoc(adminRef);
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: user.uid,
          email: safeEmail,
          grantedBy: 'system-bootstrap',
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${user.uid}`);
    }
  } else {
    try {
      const adminSnap = await getDoc(adminRef);
      isAdmin = adminSnap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `admins/${user.uid}`);
    }
  }

  let existingUserSnap;
  try {
    existingUserSnap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  let spacecraftSnap;
  try {
    spacecraftSnap = await getDocs(
      query(collection(db, 'spacecrafts'), where('activeCrewCount', '>=', 0))
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'spacecrafts');
  }

  let defaultAstronautId = 'ast-elena-vance';
  let ownedAstronautId: string | null = null;

  if (spacecraftSnap.empty) {
    const scBatch = writeBatch(db);
    const spacecrafts = buildSeedSpacecrafts(user.uid);

    for (const sc of spacecrafts) {
      scBatch.set(doc(db, 'spacecrafts', sc.id), {
        ...sc,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await scBatch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'seed_spacecrafts_batch');
    }

    const astBatch = writeBatch(db);
    const subBatch = writeBatch(db);
    let hasSubWrites = false;

    if (isAdmin) {
      const astronauts = buildSeedAstronauts(user.uid);
      for (const ast of astronauts) {
        astBatch.set(doc(db, 'astronauts', ast.id), {
          ...ast,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        const defaultHabits: Record<string, boolean> = {
          supplements_stack: ast.loggedInToday,
          metabolic_window: ast.loggedInToday && ast.healthScore >= 80,
          ared_resistance: ast.loggedInToday && ast.telemetry.aredLoadPct >= 85,
          zone2_cardio: ast.loggedInToday && ast.healthScore >= 82,
          radiation_mitigation: ast.loggedInToday,
          circadian_winddown: ast.healthScore >= 85,
          sleep_recovery_stack: ast.telemetry.sleepScore >= 85,
        };
        const completedCount = Object.values(defaultHabits).filter(Boolean).length;

        hasSubWrites = true;
        subBatch.set(doc(db, 'astronauts', ast.id, 'checklists', today), {
          astronautId: ast.id,
          dateKey: today,
          ownerUid: user.uid,
          mood: ast.mood,
          fatigue: ast.fatigue,
          stress: ast.stress,
          sorenessNote:
            ast.id === 'ast-marcus-chen'
              ? 'Mild lumbar stiffness post-ARED deadlift set.'
              : ast.id === 'ast-maya-kowalski'
                ? 'Right calf harness tightness after T2 run.'
                : '',
          habits: defaultHabits,
          completedCount,
          totalCount: BLUEPRINT_HABITS.length,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        if (ast.id === 'ast-elena-vance') {
          subBatch.set(doc(db, 'astronauts', ast.id, 'reports', 'rep-vance-sans-01'), {
            astronautId: ast.id,
            authorUid: user.uid,
            authorName: ast.name,
            category: 'anomaly_detected',
            zoneId: 'cranial_ocular',
            title: 'Mild SANS Optic Sheath Shift Detected',
            detail:
              'Automated OCT scan indicated +14% optic nerve sheath diameter. Scheduled 30-min LBNP fluid redistribution protocol.',
            status: 'open',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          subBatch.set(doc(db, 'astronauts', ast.id, 'reports', 'rep-vance-solved-01'), {
            astronautId: ast.id,
            authorUid: user.uid,
            authorName: ast.name,
            category: 'anomaly_resolved',
            zoneId: 'cardiopulmonary',
            title: 'Cabin CO2 Scrubber Spike Mitigated',
            detail:
              'CDRA bed swap restored CO2 partial pressure from 2.8 mmHg to 1.9 mmHg; overnight Oura HRV recovered +12 ms.',
            status: 'resolved',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (ast.id === 'ast-soren-miller') {
          subBatch.set(doc(db, 'astronauts', ast.id, 'reports', 'rep-miller-rad-01'), {
            astronautId: ast.id,
            authorUid: user.uid,
            authorName: 'Earth Flight Surgeon',
            category: 'anomaly_detected',
            zoneId: 'abdominal_metabolic',
            title: 'NRHO Solar Particle Event Alert (2.64 mSv/d)',
            detail:
              'Gateway dosimeter exceeded 2.0 mSv/day threshold. Crew advised to shelter in polyethylene bay and take Blueprint antioxidant boost.',
            status: 'open',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (ast.id === 'ast-marcus-chen') {
          subBatch.set(doc(db, 'astronauts', ast.id, 'reports', 'rep-chen-lumbar-01'), {
            astronautId: ast.id,
            authorUid: user.uid,
            authorName: ast.name,
            category: 'soreness_report',
            zoneId: 'lumbar_pelvis',
            title: 'Lumbar Stiffness Reported After ARED',
            detail:
              'Astronaut logged 4/10 lower-back tightness following heavy resistive deadlift block. Vitamin D3/K2 + 30% deload applied.',
            status: 'open',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      ownedAstronautId = 'ast-elena-vance';
    } else {
      const personalId = `ast-crew-${user.uid.slice(0, 12).replace(/[^a-zA-Z0-9_-]/g, '')}`;
      defaultAstronautId = personalId;
      ownedAstronautId = personalId;
      const isTestAstronaut = normalizedEmail === 'secregamingtxp@gmail.com';
      const personalAstronaut: AstronautRecord = {
        id: personalId,
        astronautCode: isTestAstronaut ? 'AST-7605' : `AST-${user.uid.slice(0, 4).toUpperCase()}`,
        name:
          clampString(
            user.displayName || (isTestAstronaut ? 'Astronaut Secre' : 'Orbital Specialist'),
            90
          ) || 'Orbital Specialist',
        role: 'Flight Specialist · Blueprint Crew',
        spacecraftId: 'iss-exp-76',
        ownerUid: user.uid,
        loggedInToday: true,
        lastCheckInDate: today,
        healthScore: 91,
        mood: 'Focused',
        fatigue: 3,
        stress: 2,
        telemetry: {
          heartRateBpm: 60,
          hrvMs: 78,
          restingHrBpm: 50,
          sleepScore: 89,
          deepRemHours: 3.5,
          readinessScore: 88,
          radiationDailyMsv: 0.52,
          radiationCumulativeMsv: 31.4,
          cabinO2Pct: 20.9,
          cabinCo2MmHg: 1.9,
          skinTempDeltaC: 0.0,
          aredLoadPct: 92,
        },
        zoneStatuses: buildNominalZones(),
      };
      astBatch.set(doc(db, 'astronauts', personalId), {
        ...personalAstronaut,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await astBatch.commit();
      if (hasSubWrites) {
        await subBatch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'seed_fleet_batch');
    }
  } else {
    let astSnap;
    try {
      astSnap = await getDocs(
        query(collection(db, 'astronauts'), where('healthScore', '>=', 0))
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'astronauts');
    }
    const existingAstronauts = astSnap.docs.map((d) => d.data() as AstronautRecord);

    if (isAdmin) {
      const seedAstronauts = buildSeedAstronauts(user.uid);
      const missingSeeds = seedAstronauts.filter(
        (seed) => !existingAstronauts.some((a) => a.id === seed.id)
      );
      if (missingSeeds.length > 0) {
        const batch = writeBatch(db);
        for (const ast of missingSeeds) {
          batch.set(doc(db, 'astronauts', ast.id), {
            ...ast,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'seed_missing_fleet');
        }
      }
      const owned = existingAstronauts.find((a) => a.ownerUid === user.uid);
      ownedAstronautId = owned?.id ?? 'ast-elena-vance';
      defaultAstronautId = owned?.id ?? 'ast-elena-vance';
    } else {
      const owned = existingAstronauts.find((a) => a.ownerUid === user.uid);
      if (owned) {
        defaultAstronautId = owned.id;
        ownedAstronautId = owned.id;
      } else {
        const personalId = `ast-crew-${user.uid.slice(0, 12).replace(/[^a-zA-Z0-9_-]/g, '')}`;
        defaultAstronautId = personalId;
        ownedAstronautId = personalId;
        const firstSpacecraft = spacecraftSnap.docs[0]?.id ?? 'iss-exp-76';
        const isTestAstronaut = normalizedEmail === 'secregamingtxp@gmail.com';
        const personalAstronaut: AstronautRecord = {
          id: personalId,
          astronautCode: isTestAstronaut ? 'AST-7605' : `AST-${user.uid.slice(0, 4).toUpperCase()}`,
          name:
            clampString(
              user.displayName || (isTestAstronaut ? 'Astronaut Secre' : 'Orbital Specialist'),
              90
            ) || 'Orbital Specialist',
          role: 'Flight Specialist · Blueprint Crew',
          spacecraftId: firstSpacecraft,
          ownerUid: user.uid,
          loggedInToday: true,
          lastCheckInDate: today,
          healthScore: 91,
          mood: 'Focused',
          fatigue: 3,
          stress: 2,
          telemetry: {
            heartRateBpm: 60,
            hrvMs: 78,
            restingHrBpm: 50,
            sleepScore: 89,
            deepRemHours: 3.5,
            readinessScore: 88,
            radiationDailyMsv: 0.52,
            radiationCumulativeMsv: 31.4,
            cabinO2Pct: 20.9,
            cabinCo2MmHg: 1.9,
            skinTempDeltaC: 0.0,
            aredLoadPct: 92,
          },
          zoneStatuses: buildNominalZones(),
        };
        try {
          await setDoc(doc(db, 'astronauts', personalId), {
            ...personalAstronaut,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `astronauts/${personalId}`);
        }
      }
    }
  }

  const assignedRole = isAdmin ? 'admin' : 'astronaut';

  if (!existingUserSnap.exists()) {
    try {
      await setDoc(userRef, {
        uid: user.uid,
        displayName: safeDisplayName,
        email: clampString(user.email || 'crew@halo.space', 200) || 'crew@halo.space',
        activeAstronautId: defaultAstronautId,
        preferredView: 'astronaut',
        role: assignedRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }
    return {
      activeAstronautId: defaultAstronautId,
      ownedAstronautId,
      preferredView: 'astronaut',
      isAdmin,
    };
  }

  const data = existingUserSnap.data();
  if (isAdmin && data.role !== 'admin') {
    try {
      await updateDoc(userRef, {
        role: 'admin',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
  }

  const savedView = (data.preferredView as WorkspaceView) || 'astronaut';
  return {
    activeAstronautId: isAdmin
      ? ((data.activeAstronautId as string) || defaultAstronautId)
      : (ownedAstronautId || defaultAstronautId),
    ownedAstronautId,
    preferredView: isAdmin ? savedView : 'astronaut',
    isAdmin,
  };
}

export function subscribeSpacecrafts(
  onUpdate: (items: SpacecraftRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (isDemoModeEnabled()) {
    demoSpacecraftsListeners.add(onUpdate);
    if (cachedDemoSpacecrafts.length > 0) {
      onUpdate(cachedDemoSpacecrafts);
    }
    const stopPoller = createPoller(
      async () => {
        const fleet = await fetchFleet();
        cachedDemoSpacecrafts = (fleet.spacecraft || []).map(mapFleetSpacecraftToRecord);
        demoSpacecraftsListeners.forEach((cb) => cb(cachedDemoSpacecrafts));
      },
      5000,
      onError
    );
    return () => {
      demoSpacecraftsListeners.delete(onUpdate);
      stopPoller();
    };
  }

  const path = 'spacecrafts';
  const q = query(collection(db, path), where('activeCrewCount', '>=', 0));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as SpacecraftRecord);
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeAstronauts(
  onUpdate: (items: AstronautRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (isDemoModeEnabled()) {
    demoAstronautsListeners.add(onUpdate);
    if (cachedDemoMirrors.size > 0) {
      notifyDemoAstronautsListeners();
    }
    const stopPoller = createPoller(
      async () => {
        const mirrors = await Promise.all(
          [1, 2, 3, 4, 5, 6, 7, 8].map((id) => fetchAstronautMirror(id))
        );
        for (const m of mirrors) {
          cachedDemoMirrors.set(m.status.astronaut.id, m);
          notifyDemoMirrorListenersForAstronaut(m);
        }
        notifyDemoAstronautsListeners();
      },
      5000,
      onError
    );
    return () => {
      demoAstronautsListeners.delete(onUpdate);
      stopPoller();
    };
  }

  const path = 'astronauts';
  const q = query(collection(db, path), where('healthScore', '>=', 0));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as AstronautRecord);
      onUpdate(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeChecklist(
  astronautId: string,
  dateKey: string,
  onUpdate: (item: DailyChecklistRecord | null) => void,
  onError?: (err: Error) => void
): () => void {
  if (isDemoModeEnabled()) {
    const astIdStr = mapIdToString(mapIdToNumber(astronautId));
    let set = demoChecklistListeners.get(astIdStr);
    if (!set) {
      set = new Set();
      demoChecklistListeners.set(astIdStr, set);
    }
    set.add(onUpdate);

    const existingMirror = cachedDemoMirrors.get(mapIdToNumber(astronautId));
    if (existingMirror) {
      onUpdate(buildChecklistWithLocalHabits(existingMirror));
    }

    const stopPoller = createPoller(
      async () => {
        await refreshDemoAstronaut(astIdStr);
      },
      5000,
      onError
    );

    return () => {
      set?.delete(onUpdate);
      stopPoller();
    };
  }

  const path = `astronauts/${astronautId}/checklists/${dateKey}`;
  return onSnapshot(
    doc(db, 'astronauts', astronautId, 'checklists', dateKey),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
      } else {
        onUpdate(snap.data() as DailyChecklistRecord);
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export function subscribeReports(
  astronautId: string,
  onUpdate: (items: MedicalReportRecord[]) => void,
  onError?: (err: Error) => void
): () => void {
  if (isDemoModeEnabled()) {
    const astIdStr = mapIdToString(mapIdToNumber(astronautId));
    let set = demoReportsListeners.get(astIdStr);
    if (!set) {
      set = new Set();
      demoReportsListeners.set(astIdStr, set);
    }
    set.add(onUpdate);

    const existingMirror = cachedDemoMirrors.get(mapIdToNumber(astronautId));
    if (existingMirror) {
      const reports = (existingMirror.reports || []).map((r) =>
        mapBackendReportToRecord(r, existingMirror.status.astronaut.name)
      );
      onUpdate(reports);
    }

    return () => {
      set?.delete(onUpdate);
    };
  }

  const path = `astronauts/${astronautId}/reports`;
  const q = query(
    collection(db, 'astronauts', astronautId, 'reports'),
    where('astronautId', '==', astronautId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: MedicalReportRecord[] = snap.docs
        .map((d) => {
          const raw = d.data();
          const ts = raw.createdAt instanceof Timestamp ? raw.createdAt.toMillis() : Date.now();
          return {
            id: d.id,
            astronautId: raw.astronautId,
            authorUid: raw.authorUid,
            authorName: raw.authorName,
            category: raw.category,
            zoneId: raw.zoneId,
            title: raw.title,
            detail: raw.detail,
            status: raw.status,
            createdAtMs: ts,
          };
        })
        .sort((a, b) => b.createdAtMs - a.createdAtMs);
      onUpdate(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (err) {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)));
        else throw err;
      }
    }
  );
}

export interface SaveChecklistResult {
  awardedNow: boolean;
  outcome: VitalsOutcome;
  pointsDelta: number;
  points: number;
  streak: number;
}

export async function saveChecklistAndTelemetry(params: {
  astronaut: AstronautRecord;
  user: User;
  habits: Record<string, boolean>;
  mood: AstronautMood;
  fatigue: number;
  stress: number;
  sorenessNote: string;
  exerciseMinutes?: number | null;
  fluidIntakeL?: number | null;
  logReportNote?: boolean;
  submitVitals?: boolean;
  targetTime?: string;
}): Promise<SaveChecklistResult | null> {
  const {
    astronaut,
    user,
    habits,
    mood,
    fatigue,
    stress,
    sorenessNote,
    exerciseMinutes,
    fluidIntakeL,
    logReportNote,
    submitVitals,
    targetTime,
  } = params;
  const dateKey =
    (astronaut.currentUtcDate ? astronaut.currentUtcDate.slice(0, 10) : '') || getTodayDateKey();
  const completedCount = BLUEPRINT_HABITS.filter((h) => Boolean(habits[h.id])).length;
  const clampedFatigue = clampInt(fatigue, 1, 10);
  const clampedStress = clampInt(stress, 1, 10);
  const cleanNote = clampString(sorenessNote, 500);

  if (isDemoModeEnabled()) {
    const numId = mapIdToNumber(astronaut.id);
    const existingMirror = cachedDemoMirrors.get(numId);
    const anchorDate =
      existingMirror?.status?.todayChecklist?.date ||
      existingMirror?.status?.mission?.latestRingTimestamp?.slice(0, 10) ||
      dateKey;

    saveLocalChecklistState(astronaut.id, anchorDate, {
      habits,
      sorenessNote: cleanNote,
    });

    let vitalsResult: SaveChecklistResult | null = null;

    if (submitVitals) {
      const moodNum = mapMoodToNumber(mood);
      const exVal =
        exerciseMinutes !== undefined
          ? exerciseMinutes
          : astronaut.telemetry.exerciseMinutes ?? 60;
      const fluidVal =
        fluidIntakeL !== undefined
          ? fluidIntakeL
          : astronaut.telemetry.fluidIntakeL ?? 2.4;

      await postAstronautChecklist(numId, {
        mood: moodNum,
        fatigue: clampedFatigue,
        stress: clampedStress,
        exercise_minutes: exVal,
        fluid_intake_l: fluidVal,
      });

      const baseTracking = getLocalVitalsTracking(astronaut.id);
      const withTarget = targetTime
        ? { ...baseTracking, targetTime: normalizeTargetTime(targetTime) }
        : baseTracking;
      const submission = applyDailyVitalsSubmission(withTarget);
      const cleanTracking = saveLocalVitalsTracking(astronaut.id, submission.tracking);
      vitalsResult = {
        awardedNow: submission.awardedNow,
        outcome: submission.outcome,
        pointsDelta: submission.pointsDelta,
        points: cleanTracking.points,
        streak: cleanTracking.streak,
      };
    }

    await refreshDemoAstronaut(astronaut.id);
    return vitalsResult;
  }

  const newHealthScore = computeHealthScore(
    astronaut.telemetry,
    astronaut.zoneStatuses,
    habits,
    clampedFatigue,
    clampedStress
  );

  const checklistPath = `astronauts/${astronaut.id}/checklists/${dateKey}`;
  const checklistRef = doc(db, 'astronauts', astronaut.id, 'checklists', dateKey);

  try {
    const existing = await getDoc(checklistRef);
    if (!existing.exists()) {
      await setDoc(checklistRef, {
        astronautId: astronaut.id,
        dateKey,
        ownerUid: user.uid,
        mood,
        fatigue: clampedFatigue,
        stress: clampedStress,
        sorenessNote: cleanNote,
        habits,
        completedCount,
        totalCount: BLUEPRINT_HABITS.length,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(checklistRef, {
        mood,
        fatigue: clampedFatigue,
        stress: clampedStress,
        sorenessNote: cleanNote,
        habits,
        completedCount,
        totalCount: BLUEPRINT_HABITS.length,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, checklistPath);
  }

  let vitalsResult: SaveChecklistResult | null = null;
  const astUpdate: Record<string, unknown> = {
    loggedInToday: true,
    lastCheckInDate: dateKey,
    healthScore: newHealthScore,
    mood,
    fatigue: clampedFatigue,
    stress: clampedStress,
    updatedAt: serverTimestamp(),
  };

  if (submitVitals) {
    const baseTracking = normalizeVitalsTracking(astronaut.vitalsTracking);
    const withTarget = targetTime
      ? { ...baseTracking, targetTime: normalizeTargetTime(targetTime) }
      : baseTracking;
    const submission = applyDailyVitalsSubmission(withTarget);
    const cleanTracking = sanitizeVitalsTracking(submission.tracking);
    astUpdate.vitalsTracking = cleanTracking;
    vitalsResult = {
      awardedNow: submission.awardedNow,
      outcome: submission.outcome,
      pointsDelta: submission.pointsDelta,
      points: cleanTracking.points,
      streak: cleanTracking.streak,
    };
  }

  const astPath = `astronauts/${astronaut.id}`;
  try {
    await updateDoc(doc(db, 'astronauts', astronaut.id), astUpdate);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, astPath);
  }

  if (logReportNote) {
    const repId = `rep-chk-${Date.now()}`;
    const repPath = `astronauts/${astronaut.id}/reports/${repId}`;
    const vitalsSuffix = vitalsResult
      ? vitalsResult.awardedNow
        ? ` Vitals check-in (${vitalsResult.outcome.replace('_', ' ')}): +${vitalsResult.pointsDelta} pts · Streak ${vitalsResult.streak}d.`
        : ` Vitals updated (already scored today · Streak ${vitalsResult.streak}d).`
      : '';
    try {
      await setDoc(doc(db, 'astronauts', astronaut.id, 'reports', repId), {
        astronautId: astronaut.id,
        authorUid: user.uid,
        authorName: clampString(astronaut.name, 100),
        category: 'checklist_update',
        zoneId: 'all',
        title: `Blueprint Check-In (${completedCount}/${BLUEPRINT_HABITS.length} Goals)`,
        detail: clampString(
          cleanNote
            ? `Mood: ${mood} · Fatigue: ${clampedFatigue}/10 · Stress: ${clampedStress}/10. Note: ${cleanNote}.${vitalsSuffix}`
            : `Mood: ${mood} · Fatigue: ${clampedFatigue}/10 · Stress: ${clampedStress}/10. Protocol progress synced.${vitalsSuffix}`,
          1000
        ),
        status: 'logged',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, repPath);
    }
  }

  return vitalsResult;
}

export async function updateVitalsTargetTime(params: {
  astronaut: AstronautRecord;
  targetTime: string;
}): Promise<void> {
  const { astronaut, targetTime } = params;

  if (isDemoModeEnabled()) {
    const base = getLocalVitalsTracking(astronaut.id);
    const { tracking } = evaluateMissedDays(base);
    saveLocalVitalsTracking(astronaut.id, {
      ...tracking,
      targetTime: normalizeTargetTime(targetTime),
    });
    notifyDemoAstronautsListeners();
    return;
  }

  const { tracking } = evaluateMissedDays(astronaut.vitalsTracking);
  const nextTracking = sanitizeVitalsTracking({
    ...tracking,
    targetTime: normalizeTargetTime(targetTime),
  });

  try {
    await updateDoc(doc(db, 'astronauts', astronaut.id), {
      vitalsTracking: nextTracking,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `astronauts/${astronaut.id}`);
  }
}

export async function reconcileAstronautVitalsPenalty(
  astronaut: AstronautRecord
): Promise<boolean> {
  if (isDemoModeEnabled()) {
    const base = getLocalVitalsTracking(astronaut.id);
    const { tracking, penalizedNow } = evaluateMissedDays(base);
    if (!penalizedNow) return false;
    saveLocalVitalsTracking(astronaut.id, tracking);
    notifyDemoAstronautsListeners();
    return true;
  }

  const { tracking, penalizedNow } = evaluateMissedDays(astronaut.vitalsTracking);
  if (!penalizedNow) return false;

  const cleanTracking = sanitizeVitalsTracking(tracking);
  try {
    await updateDoc(doc(db, 'astronauts', astronaut.id), {
      vitalsTracking: cleanTracking,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `astronauts/${astronaut.id}`);
  }
  return true;
}

export async function simulateMissedVitalsDay(params: {
  astronaut: AstronautRecord;
  user: User;
}): Promise<void> {
  const { astronaut, user } = params;

  if (isDemoModeEnabled()) {
    const base = getLocalVitalsTracking(astronaut.id);
    const nextTracking = applySimulatedMissedDay(base);
    saveLocalVitalsTracking(astronaut.id, nextTracking);
    notifyDemoAstronautsListeners();
    return;
  }

  const nextTracking = sanitizeVitalsTracking(
    applySimulatedMissedDay(astronaut.vitalsTracking)
  );

  try {
    await updateDoc(doc(db, 'astronauts', astronaut.id), {
      vitalsTracking: nextTracking,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `astronauts/${astronaut.id}`);
  }

  const repId = `rep-miss-${Date.now()}`;
  try {
    await setDoc(doc(db, 'astronauts', astronaut.id, 'reports', repId), {
      astronautId: astronaut.id,
      authorUid: user.uid,
      authorName: 'HALO Telemetry Engine',
      category: 'checklist_update',
      zoneId: 'all',
      title: 'Missed Daily Vitals Check-In (-10 pts)',
      detail: `No vitals submitted for previous day. Streak reset to 0, 10 pts deducted (score: ${nextTracking.points}), and next on-time reward reset to ${getOnTimeRewardForSteps(nextTracking.bonusSteps)} pts.`,
      status: 'logged',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `astronauts/${astronaut.id}/reports/${repId}`);
  }
}

export async function simulateNextVitalsDay(params: {
  astronaut: AstronautRecord;
  user: User;
}): Promise<{ missed: boolean }> {
  const { astronaut, user } = params;

  if (isDemoModeEnabled()) {
    const base = getLocalVitalsTracking(astronaut.id);
    const { tracking, missed } = applySimulatedNextDay(base);
    saveLocalVitalsTracking(astronaut.id, tracking);
    notifyDemoAstronautsListeners();
    return { missed };
  }

  const { tracking, missed } = applySimulatedNextDay(astronaut.vitalsTracking);
  const nextTracking = sanitizeVitalsTracking(tracking);

  try {
    await updateDoc(doc(db, 'astronauts', astronaut.id), {
      vitalsTracking: nextTracking,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `astronauts/${astronaut.id}`);
  }

  if (missed) {
    const repId = `rep-miss-${Date.now()}`;
    try {
      await setDoc(doc(db, 'astronauts', astronaut.id, 'reports', repId), {
        astronautId: astronaut.id,
        authorUid: user.uid,
        authorName: 'HALO Telemetry Engine',
        category: 'checklist_update',
        zoneId: 'all',
        title: 'Day Elapsed Without Vitals (-10 pts)',
        detail: `Calendar advanced without a daily vitals submission. Streak reset to 0, 10 pts deducted (score: ${nextTracking.points}), and base reward reset to 20 pts.`,
        status: 'logged',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `astronauts/${astronaut.id}/reports/${repId}`);
    }
  }

  return { missed };
}

export async function reportZoneSoreness(params: {
  astronaut: AstronautRecord;
  user: User;
  zoneId: AnatomicalZoneId;
  sorenessLevel: 'caution' | 'critical' | 'nominal';
  sorenessScore?: number;
  bodyPartId?: BackendBodyPartId;
  note: string;
  habits: Record<string, boolean>;
}): Promise<void> {
  const {
    astronaut,
    user,
    zoneId,
    sorenessLevel,
    sorenessScore,
    bodyPartId,
    note,
    habits,
  } = params;

  if (isDemoModeEnabled()) {
    const numId = mapIdToNumber(astronaut.id);
    const targetPart: BackendBodyPartId =
      bodyPartId || ZONE_TO_BODY_PARTS[zoneId]?.[0] || 'chest';
    const numericLevel =
      typeof sorenessScore === 'number' && !Number.isNaN(sorenessScore)
        ? clampInt(sorenessScore, 0, 10)
        : mapSorenessSeverityToLevel(sorenessLevel);

    await postBodyPartReport(numId, {
      body_part_id: targetPart,
      soreness_level: numericLevel,
      note: clampString(note, 220),
    });

    await refreshDemoAstronaut(astronaut.id);
    return;
  }

  const protocol = NASA_ZONE_PROTOCOLS[zoneId];
  const effectiveSeverity = sorenessLevel === 'nominal' ? 'nominal' : sorenessLevel;
  const reason = clampString(
    note ||
      `Astronaut reported ${effectiveSeverity === 'critical' ? 'acute pain' : 'soreness'} in ${protocol.label}.`,
    220
  );

  const nextZones: Record<AnatomicalZoneId, ZoneStatus> = {
    ...astronaut.zoneStatuses,
    [zoneId]: {
      severity: effectiveSeverity,
      reason,
      sorenessReported: effectiveSeverity !== 'nominal',
      sorenessScore:
        typeof sorenessScore === 'number'
          ? sorenessScore
          : effectiveSeverity === 'critical'
            ? 8
            : effectiveSeverity === 'caution'
              ? 5
              : 0,
      updatedAtIso: new Date().toISOString(),
    },
  };

  const nextHealthScore = computeHealthScore(
    astronaut.telemetry,
    nextZones,
    habits,
    astronaut.fatigue,
    astronaut.stress
  );

  const astPath = `astronauts/${astronaut.id}`;
  try {
    await updateDoc(doc(db, 'astronauts', astronaut.id), {
      zoneStatuses: nextZones,
      healthScore: nextHealthScore,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, astPath);
  }

  const repId = `rep-sore-${Date.now()}`;
  const repPath = `astronauts/${astronaut.id}/reports/${repId}`;
  try {
    await setDoc(doc(db, 'astronauts', astronaut.id, 'reports', repId), {
      astronautId: astronaut.id,
      authorUid: user.uid,
      authorName: clampString(astronaut.name, 100),
      category: 'soreness_report',
      zoneId,
      title: `${protocol.label}: ${effectiveSeverity === 'critical' ? 'Acute Pain Flagged' : 'Soreness Logged'}`,
      detail: reason,
      status: effectiveSeverity === 'nominal' ? 'resolved' : 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, repPath);
  }
}

export interface ResolveAnomalyResult {
  resolved: boolean;
  message: string;
}

export async function resolveZoneAnomaly(params: {
  astronaut: AstronautRecord;
  user: User;
  zoneId: AnatomicalZoneId;
  habits: Record<string, boolean>;
  resolutionNote: string;
  actorName: string;
}): Promise<ResolveAnomalyResult> {
  const { astronaut, user, zoneId, habits, resolutionNote, actorName } = params;

  if (isDemoModeEnabled()) {
    const numId = mapIdToNumber(astronaut.id);
    const zoneStatus = astronaut.zoneStatuses[zoneId];
    const sorenessParts = (zoneStatus?.parts || [])
      .filter((p) => p.reasons.some((r) => r.toLowerCase().includes('manual soreness')))
      .map((p) => p.id);

    if (sorenessParts.length === 0 && !zoneStatus?.sorenessReported) {
      return {
        resolved: false,
        message:
          'Sensor-driven alert: resolves automatically when telemetry readings return to green.',
      };
    }

    const zoneParts = ZONE_TO_BODY_PARTS[zoneId] || [];
    const targets = sorenessParts.length > 0 ? sorenessParts : zoneParts.slice(0, 1);
    for (const partId of targets) {
      await postBodyPartReport(numId, {
        body_part_id: partId,
        soreness_level: 0,
        note: clampString(resolutionNote || `Cleared soreness on ${partId}`, 220),
      });
    }
    await refreshDemoAstronaut(astronaut.id);
    return {
      resolved: true,
      message: `Cleared manual soreness (0/10) on ${targets.join(', ')}.`,
    };
  }

  const protocol = NASA_ZONE_PROTOCOLS[zoneId];
  const nominal = buildNominalZones()[zoneId];

  const nextZones: Record<AnatomicalZoneId, ZoneStatus> = {
    ...astronaut.zoneStatuses,
    [zoneId]: nominal,
  };

  const nextHealthScore = computeHealthScore(
    astronaut.telemetry,
    nextZones,
    habits,
    astronaut.fatigue,
    astronaut.stress
  );

  try {
    await updateDoc(doc(db, 'astronauts', astronaut.id), {
      zoneStatuses: nextZones,
      healthScore: nextHealthScore,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `astronauts/${astronaut.id}`);
  }

  const repId = `rep-res-${Date.now()}`;
  try {
    await setDoc(doc(db, 'astronauts', astronaut.id, 'reports', repId), {
      astronautId: astronaut.id,
      authorUid: user.uid,
      authorName: clampString(actorName, 100),
      category: 'anomaly_resolved',
      zoneId,
      title: `${protocol.label}: Countermeasure Complete`,
      detail: clampString(
        resolutionNote || 'NASA countermeasure completed; telemetry returned to nominal.',
        900
      ),
      status: 'resolved',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `astronauts/${astronaut.id}/reports/${repId}`);
  }
  return {
    resolved: true,
    message: 'Countermeasure complete; zone returned to nominal.',
  };
}

export async function triggerTelemetryScenario(params: {
  astronaut: AstronautRecord;
  user: User;
  scenario: SimulationScenarioType;
  habits: Record<string, boolean>;
}): Promise<void> {
  const { astronaut, user, scenario, habits } = params;

  if (isDemoModeEnabled()) {
    const result = await runSimulationScenario(astronaut.id, scenario);
    if (result.resetDemo) {
      await refreshAllDemoData();
    } else {
      await refreshDemoAstronaut(astronaut.id);
    }
    return;
  }

  let nextTelemetry = { ...astronaut.telemetry };
  let nextZones = { ...astronaut.zoneStatuses };
  let reportTitle = '';
  let reportDetail = '';
  let reportZone: AnatomicalZoneId | 'all' = 'all';
  let category: MedicalReportRecord['category'] = 'anomaly_detected';
  let status: MedicalReportRecord['status'] = 'open';

  if (scenario === 'solar_spike') {
    nextTelemetry = {
      ...nextTelemetry,
      radiationDailyMsv: 2.85,
      radiationCumulativeMsv: Number((nextTelemetry.radiationCumulativeMsv + 2.3).toFixed(1)),
      hrvMs: Math.max(38, nextTelemetry.hrvMs - 16),
    };
    nextZones.abdominal_metabolic = {
      severity: 'critical',
      reason:
        'Solar Particle Event spike (2.85 mSv/day) — retreat to shielded storm bay & deploy antioxidants',
    };
    reportZone = 'abdominal_metabolic';
    reportTitle = 'Simulated Solar Particle Event (2.85 mSv/day)';
    reportDetail =
      'Spacecraft dosimetry crossed critical threshold. Immediate storm-shelter relocation and Blueprint radioprotective antioxidants advised.';
  } else if (scenario === 'sans_fluid' || scenario === 'cabin_co2_rise') {
    nextTelemetry = {
      ...nextTelemetry,
      cabinCo2MmHg: 4.35,
      sleepScore: Math.max(62, nextTelemetry.sleepScore - 14),
    };
    nextZones.cranial_ocular = {
      severity: 'caution',
      reason: 'Elevated cabin CO2 (4.35 mmHg) — inspect CDRA scrubber and cabin ventilation',
    };
    reportZone = 'cranial_ocular';
    reportTitle = 'Cabin CO2 Rise (>4.0 mmHg) Alert';
    reportDetail =
      'Habitat CO2 partial pressure exceeded 4.0 mmHg warning threshold. Verify CDRA scrubber bed and air circulation.';
  } else if (scenario === 'cardio_strain') {
    nextTelemetry = {
      ...nextTelemetry,
      heartRateBpm: 104,
      restingHrBpm: 104,
      hrvMs: 26,
      readinessScore: Math.max(54, nextTelemetry.readinessScore - 18),
    };
    nextZones.cardiopulmonary = {
      severity: 'critical',
      reason:
        'Oura Ring HRV dropped to 26 ms with elevated RHR (104 bpm) — autonomic overload detected',
    };
    reportZone = 'cardiopulmonary';
    reportTitle = 'Autonomic Cardiac Strain Detected by Oura Ring';
    reportDetail =
      'Oura Ring Gen 4 telemetry indicates sharp HRV suppression and elevated resting heart rate. Suspend high-intensity EVA and initiate resonance recovery.';
  } else {
    nextTelemetry = {
      ...nextTelemetry,
      heartRateBpm: 58,
      hrvMs: 79,
      restingHrBpm: 49,
      sleepScore: 89,
      readinessScore: 88,
      radiationDailyMsv: 0.52,
      cabinCo2MmHg: 1.9,
      skinTempDeltaC: 0.0,
    };
    nextZones = buildNominalZones();
    category = 'anomaly_resolved';
    status = 'resolved';
    reportTitle = 'All Systems Restored to Nominal Baseline';
    reportDetail =
      'Oura Ring biometrics and spacecraft environmental sensors stabilized across all 7 anatomical zones.';
  }

  const nextHealthScore = computeHealthScore(
    nextTelemetry,
    nextZones,
    habits,
    astronaut.fatigue,
    astronaut.stress
  );

  try {
    await updateDoc(doc(db, 'astronauts', astronaut.id), {
      telemetry: nextTelemetry,
      zoneStatuses: nextZones,
      healthScore: nextHealthScore,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `astronauts/${astronaut.id}`);
  }

  const repId = `rep-sim-${Date.now()}`;
  try {
    await setDoc(doc(db, 'astronauts', astronaut.id, 'reports', repId), {
      astronautId: astronaut.id,
      authorUid: user.uid,
      authorName: 'HALO Telemetry Engine',
      category,
      zoneId: reportZone,
      title: reportTitle,
      detail: reportDetail,
      status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `astronauts/${astronaut.id}/reports/${repId}`);
  }
}

export async function submitCommandDirective(params: {
  astronautId: string;
  user: User;
  title: string;
  detail: string;
  zoneId?: string;
}): Promise<void> {
  const { astronautId, user, title, detail, zoneId = 'all' } = params;

  if (isDemoModeEnabled()) {
    const numId = mapIdToNumber(astronautId);
    await postAstronautDirective(numId, {
      title: clampString(title, 140),
      detail: clampString(detail, 1000),
      zone_id: zoneId,
    });
    await refreshDemoAstronaut(astronautId);
    return;
  }

  const repId = `rep-cmd-${Date.now()}`;
  try {
    await setDoc(doc(db, 'astronauts', astronautId, 'reports', repId), {
      astronautId,
      authorUid: user.uid,
      authorName: clampString(
        user.displayName ? `Flight Surgeon (${user.displayName})` : 'Earth Flight Surgeon',
        100
      ),
      category: 'command_directive',
      zoneId,
      title: clampString(title, 140),
      detail: clampString(detail, 1000),
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `astronauts/${astronautId}/reports/${repId}`);
  }
}

// ============================================================================
// CLINICAL ENDPOINT ACTIONS FOR ASTRONAUT VIEW (SYMPTOMS, ACTIS, EVA)
// ============================================================================

export async function submitSymptomCheck(params: {
  astronautId: string | number;
  symptomKey: string;
  severity: number;
  bodyPartId?: BackendBodyPartId | null;
}): Promise<BackendConditionMatch[]> {
  const numId = mapIdToNumber(params.astronautId);
  const res = await postAstronautSymptom(numId, {
    symptom_key: params.symptomKey.trim(),
    severity: clampInt(params.severity, 1, 10),
    body_part_id: params.bodyPartId || null,
  });
  await refreshDemoAstronaut(numId);
  return res.matchedConditions;
}

export async function submitActisResult(params: {
  astronautId: string | number;
  dDimerNgMl: number;
}): Promise<{
  d_dimer_ng_ml: number;
  matchedConditions: BackendConditionMatch[];
}> {
  const numId = mapIdToNumber(params.astronautId);
  const res = await postAstronautActis(numId, {
    d_dimer_ng_ml: Number(params.dDimerNgMl),
  });
  await refreshDemoAstronaut(numId);
  return {
    d_dimer_ng_ml: res.d_dimer_ng_ml,
    matchedConditions: res.matchedConditions,
  };
}

export async function submitEvaLog(params: {
  astronautId: string | number;
  startTimeIso: string;
  endTimeIso: string;
}): Promise<{ start_time: string; end_time: string }> {
  const numId = mapIdToNumber(params.astronautId);
  const res = await postAstronautEva(numId, {
    start_time: params.startTimeIso,
    end_time: params.endTimeIso,
  });
  await refreshDemoAstronaut(numId);
  return res.eva;
}
