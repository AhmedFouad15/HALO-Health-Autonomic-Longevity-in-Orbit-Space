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
import { db, handleFirestoreError, OperationType } from '../firebase';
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
      // Ensure core fleet astronauts exist even if a normal astronaut signed in first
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
    logReportNote,
    submitVitals,
    targetTime,
  } = params;
  const dateKey = getTodayDateKey();
  const completedCount = BLUEPRINT_HABITS.filter((h) => Boolean(habits[h.id])).length;
  const clampedFatigue = clampInt(fatigue, 1, 10);
  const clampedStress = clampInt(stress, 1, 10);
  const cleanNote = clampString(sorenessNote, 500);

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
  sorenessLevel: 'caution' | 'critical';
  note: string;
  habits: Record<string, boolean>;
}): Promise<void> {
  const { astronaut, user, zoneId, sorenessLevel, note, habits } = params;
  const protocol = NASA_ZONE_PROTOCOLS[zoneId];
  const reason = clampString(
    note || `Astronaut reported ${sorenessLevel === 'critical' ? 'acute pain' : 'soreness'} in ${protocol.label}.`,
    220
  );

  const nextZones: Record<AnatomicalZoneId, ZoneStatus> = {
    ...astronaut.zoneStatuses,
    [zoneId]: {
      severity: sorenessLevel,
      reason,
      sorenessReported: true,
      sorenessScore: sorenessLevel === 'critical' ? 8 : 5,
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
      title: `${protocol.label}: ${sorenessLevel === 'critical' ? 'Acute Pain Flagged' : 'Soreness Logged'}`,
      detail: reason,
      status: 'open',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, repPath);
  }
}

export async function resolveZoneAnomaly(params: {
  astronaut: AstronautRecord;
  user: User;
  zoneId: AnatomicalZoneId;
  habits: Record<string, boolean>;
  resolutionNote: string;
  actorName: string;
}): Promise<void> {
  const { astronaut, user, zoneId, habits, resolutionNote, actorName } = params;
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
      detail: clampString(resolutionNote || 'NASA countermeasure completed; telemetry returned to nominal.', 900),
      status: 'resolved',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `astronauts/${astronaut.id}/reports/${repId}`);
  }
}

export async function triggerTelemetryScenario(params: {
  astronaut: AstronautRecord;
  user: User;
  scenario: 'solar_spike' | 'sans_fluid' | 'cardio_strain' | 'restore_nominal';
  habits: Record<string, boolean>;
}): Promise<void> {
  const { astronaut, user, scenario, habits } = params;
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
      reason: 'Solar Particle Event spike (2.85 mSv/day) — retreat to shielded storm bay & deploy antioxidants',
    };
    reportZone = 'abdominal_metabolic';
    reportTitle = 'Simulated Solar Particle Event (2.85 mSv/day)';
    reportDetail =
      'Spacecraft dosimetry crossed critical threshold. Immediate storm-shelter relocation and Blueprint radioprotective antioxidants advised.';
  } else if (scenario === 'sans_fluid') {
    nextTelemetry = {
      ...nextTelemetry,
      cabinCo2MmHg: 2.9,
      sleepScore: Math.max(62, nextTelemetry.sleepScore - 14),
    };
    nextZones.cranial_ocular = {
      severity: 'caution',
      reason: 'Elevated cabin CO2 (2.9 mmHg) + microgravity cephalad fluid shift (SANS alert)',
    };
    reportZone = 'cranial_ocular';
    reportTitle = 'SANS Cephalad Fluid Shift & CO2 Alert';
    reportDetail =
      'OCT optic disc monitoring flagged elevated intracranial pressure with cabin CO2 rise. Execute LBNP session and verify CDRA scrubber.';
  } else if (scenario === 'cardio_strain') {
    nextTelemetry = {
      ...nextTelemetry,
      heartRateBpm: 94,
      restingHrBpm: nextTelemetry.restingHrBpm + 9,
      hrvMs: Math.max(36, nextTelemetry.hrvMs - 22),
      readinessScore: Math.max(54, nextTelemetry.readinessScore - 18),
    };
    nextZones.cardiopulmonary = {
      severity: 'critical',
      reason: 'Oura Ring HRV dropped >25% with elevated RHR (+9 bpm) — autonomic overload detected',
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
  const repId = `rep-cmd-${Date.now()}`;
  try {
    await setDoc(doc(db, 'astronauts', astronautId, 'reports', repId), {
      astronautId,
      authorUid: user.uid,
      authorName: clampString(user.displayName ? `Flight Surgeon (${user.displayName})` : 'Earth Flight Surgeon', 100),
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
