import { VitalsOutcome, VitalsTracking } from '../types/halo';

export const BASE_ON_TIME_POINTS = 20;
export const DELAYED_1H_POINTS = 10;
export const MISSED_DAY_PENALTY = 10;
export const MAX_BONUS_STEPS = 5; // +10% of 20 (+2) per step up to 150% (30 pts)
export const STEP_POINTS_INCREMENT = 2;

export function getLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalTimeHHMM(date: Date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function normalizeTargetTime(raw?: string): string {
  if (!raw || !/^[0-2]\d:[0-5]\d$/.test(raw)) return '08:00';
  const [h, m] = raw.split(':').map(Number);
  if (h > 23 || m > 59) return '08:00';
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = normalizeTargetTime(hhmm).split(':').map(Number);
  return h * 60 + m;
}

export function addMinutesToHHMM(hhmm: string, deltaMinutes: number): string {
  const total = (parseTimeToMinutes(hhmm) + deltaMinutes + 1440) % 1440;
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function daysBetweenDateKeys(fromKey: string, toKey: string): number {
  if (!fromKey || !toKey) return 0;
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const [ty, tm, td] = toKey.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86400000);
}

export function getPreviousDateKey(date: Date = new Date()): string {
  const prev = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  return getLocalDateKey(prev);
}

export function getOnTimeRewardForSteps(bonusSteps: number): number {
  const clamped = Math.max(0, Math.min(MAX_BONUS_STEPS, Math.round(bonusSteps)));
  return BASE_ON_TIME_POINTS + clamped * STEP_POINTS_INCREMENT;
}

export function getDefaultVitalsTracking(): VitalsTracking {
  return {
    targetTime: '08:00',
    points: 0,
    streak: 0,
    bonusSteps: 0,
    lastSubmissionDate: '',
    lastSubmissionTime: '',
    lastOutcome: 'pending',
    lastPointsDelta: 0,
    lastPenaltyDate: '',
  };
}

export function normalizeVitalsTracking(vt?: Partial<VitalsTracking> | null): VitalsTracking {
  const def = getDefaultVitalsTracking();
  if (!vt) return def;
  return {
    targetTime: normalizeTargetTime(vt.targetTime),
    points: typeof vt.points === 'number' ? Math.round(vt.points) : def.points,
    streak: typeof vt.streak === 'number' ? Math.max(0, Math.round(vt.streak)) : def.streak,
    bonusSteps:
      typeof vt.bonusSteps === 'number'
        ? Math.max(0, Math.min(MAX_BONUS_STEPS, Math.round(vt.bonusSteps)))
        : def.bonusSteps,
    lastSubmissionDate: typeof vt.lastSubmissionDate === 'string' ? vt.lastSubmissionDate : '',
    lastSubmissionTime: typeof vt.lastSubmissionTime === 'string' ? vt.lastSubmissionTime : '',
    lastOutcome: vt.lastOutcome ?? 'pending',
    lastPointsDelta: typeof vt.lastPointsDelta === 'number' ? Math.round(vt.lastPointsDelta) : 0,
    lastPenaltyDate: typeof vt.lastPenaltyDate === 'string' ? vt.lastPenaltyDate : '',
  };
}

/**
 * Checks whether a full calendar day was missed since the last submission.
 * If 1+ full days were missed and yesterday hasn't been penalized yet:
 * - Streak resets to 0
 * - Bonus resets to 0 (base 20 points)
 * - 10 points are deducted from score
 */
export function evaluateMissedDays(
  rawVt: Partial<VitalsTracking> | undefined,
  now: Date = new Date()
): { tracking: VitalsTracking; penalizedNow: boolean } {
  const vt = normalizeVitalsTracking(rawVt);
  const todayKey = getLocalDateKey(now);
  const yesterdayKey = getPreviousDateKey(now);

  if (!vt.lastSubmissionDate) {
    return { tracking: vt, penalizedNow: false };
  }

  const gapDays = daysBetweenDateKeys(vt.lastSubmissionDate, todayKey);
  if (gapDays >= 2 && vt.lastPenaltyDate !== yesterdayKey) {
    return {
      tracking: {
        ...vt,
        streak: 0,
        bonusSteps: 0,
        points: vt.points - MISSED_DAY_PENALTY,
        lastOutcome: 'missed',
        lastPointsDelta: -MISSED_DAY_PENALTY,
        lastPenaltyDate: yesterdayKey,
      },
      penalizedNow: true,
    };
  }

  return { tracking: vt, penalizedNow: false };
}

export interface VitalsWindowPreview {
  alreadySubmittedToday: boolean;
  windowStatus: 'on_time' | 'delayed_1h' | 'late';
  onTimePointsToday: number;
  pointsIfSubmittedNow: number;
  nextDayOnTimeIfOnTime: number;
  graceCutoffTime: string;
}

export function getTodayRewardPreview(
  rawVt: Partial<VitalsTracking> | undefined,
  now: Date = new Date()
): VitalsWindowPreview {
  const { tracking: vt } = evaluateMissedDays(rawVt, now);
  const todayKey = getLocalDateKey(now);
  const alreadySubmittedToday = vt.lastSubmissionDate === todayKey;

  const targetMinutes = parseTimeToMinutes(vt.targetTime);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const diffMinutes = nowMinutes - targetMinutes;

  const onTimePointsToday = getOnTimeRewardForSteps(vt.bonusSteps);
  let windowStatus: 'on_time' | 'delayed_1h' | 'late' = 'on_time';
  let pointsIfSubmittedNow = onTimePointsToday;

  if (diffMinutes > 60) {
    windowStatus = 'late';
    pointsIfSubmittedNow = 0;
  } else if (diffMinutes > 0) {
    windowStatus = 'delayed_1h';
    pointsIfSubmittedNow = DELAYED_1H_POINTS;
  }

  const nextSteps =
    windowStatus === 'on_time'
      ? Math.min(MAX_BONUS_STEPS, vt.bonusSteps + 1)
      : vt.bonusSteps;

  return {
    alreadySubmittedToday,
    windowStatus,
    onTimePointsToday,
    pointsIfSubmittedNow,
    nextDayOnTimeIfOnTime: getOnTimeRewardForSteps(nextSteps),
    graceCutoffTime: addMinutesToHHMM(vt.targetTime, 60),
  };
}

/**
 * Applies a daily vitals submission against the user's configured morning target time.
 * Only awards streak/points once per local calendar day.
 */
export function applyDailyVitalsSubmission(
  rawVt: Partial<VitalsTracking> | undefined,
  now: Date = new Date()
): {
  tracking: VitalsTracking;
  awardedNow: boolean;
  outcome: VitalsOutcome;
  pointsDelta: number;
} {
  const { tracking: vt } = evaluateMissedDays(rawVt, now);
  const todayKey = getLocalDateKey(now);
  const timeNow = getLocalTimeHHMM(now);

  if (vt.lastSubmissionDate === todayKey) {
    return {
      tracking: vt,
      awardedNow: false,
      outcome: vt.lastOutcome,
      pointsDelta: 0,
    };
  }

  const preview = getTodayRewardPreview(vt, now);
  const nextStreak = vt.streak + 1;

  if (preview.windowStatus === 'on_time') {
    const earned = preview.onTimePointsToday;
    const nextBonusSteps = Math.min(MAX_BONUS_STEPS, vt.bonusSteps + 1);
    return {
      tracking: {
        ...vt,
        points: vt.points + earned,
        streak: nextStreak,
        bonusSteps: nextBonusSteps,
        lastSubmissionDate: todayKey,
        lastSubmissionTime: timeNow,
        lastOutcome: 'on_time',
        lastPointsDelta: earned,
        lastPenaltyDate: '',
      },
      awardedNow: true,
      outcome: 'on_time',
      pointsDelta: earned,
    };
  }

  if (preview.windowStatus === 'delayed_1h') {
    return {
      tracking: {
        ...vt,
        points: vt.points + DELAYED_1H_POINTS,
        streak: nextStreak,
        bonusSteps: vt.bonusSteps, // No increase when delayed
        lastSubmissionDate: todayKey,
        lastSubmissionTime: timeNow,
        lastOutcome: 'delayed_1h',
        lastPointsDelta: DELAYED_1H_POINTS,
        lastPenaltyDate: '',
      },
      awardedNow: true,
      outcome: 'delayed_1h',
      pointsDelta: DELAYED_1H_POINTS,
    };
  }

  // > 1 hour late: 0 points, streak continues, no bonus increase
  return {
    tracking: {
      ...vt,
      points: vt.points,
      streak: nextStreak,
      bonusSteps: vt.bonusSteps,
      lastSubmissionDate: todayKey,
      lastSubmissionTime: timeNow,
      lastOutcome: 'late',
      lastPointsDelta: 0,
      lastPenaltyDate: '',
    },
    awardedNow: true,
    outcome: 'late',
    pointsDelta: 0,
  };
}

/**
 * Simulates missing a full day (streak -> 0, points -10, next reward reset to base 20).
 */
export function applySimulatedMissedDay(
  rawVt: Partial<VitalsTracking> | undefined,
  now: Date = new Date()
): VitalsTracking {
  const vt = normalizeVitalsTracking(rawVt);
  const yesterdayKey = getPreviousDateKey(now);
  return {
    ...vt,
    points: vt.points - MISSED_DAY_PENALTY,
    streak: 0,
    bonusSteps: 0,
    lastSubmissionDate: '',
    lastSubmissionTime: '',
    lastOutcome: 'missed',
    lastPointsDelta: -MISSED_DAY_PENALTY,
    lastPenaltyDate: yesterdayKey,
  };
}

/**
 * Advances simulated calendar by +1 day:
 * - If today was already submitted, unlocks today's check-in as the next consecutive day
 *   (preserving streak and bonusSteps so the next on-time reward steps up +2 pts up to 30).
 * - If today was not submitted, transitions into a missed day (-10 pts, streak 0, base 20).
 */
export function applySimulatedNextDay(
  rawVt: Partial<VitalsTracking> | undefined,
  now: Date = new Date()
): { tracking: VitalsTracking; missed: boolean } {
  const vt = normalizeVitalsTracking(rawVt);
  const todayKey = getLocalDateKey(now);
  const yesterdayKey = getPreviousDateKey(now);

  if (vt.lastSubmissionDate === todayKey) {
    return {
      tracking: {
        ...vt,
        lastSubmissionDate: yesterdayKey,
        lastPenaltyDate: '',
      },
      missed: false,
    };
  }

  return {
    tracking: applySimulatedMissedDay(vt, now),
    missed: true,
  };
}
