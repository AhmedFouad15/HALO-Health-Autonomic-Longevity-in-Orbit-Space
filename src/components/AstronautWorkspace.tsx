import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckSquare,
  ClipboardList,
  Clock,
  Compass,
  RefreshCw,
  RotateCcw,
  Square,
  Stethoscope,
  Users,
  Zap,
} from 'lucide-react';
import { BLUEPRINT_HABITS, NASA_ZONE_PROTOCOLS } from '../data/nasaProtocols';
import { SaveChecklistResult } from '../services/haloService';
import {
  AnatomicalZoneId,
  AstronautMood,
  AstronautRecord,
  DailyChecklistRecord,
  MedicalReportRecord,
  SpacecraftRecord,
} from '../types/halo';
import {
  evaluateMissedDays,
  getTodayRewardPreview,
  normalizeTargetTime,
} from '../utils/vitalsStreak';
import { BodyDiagnosticPanel } from './BodyDiagnosticPanel';
import { CircularHealthRing } from './CircularHealthRing';
import { HologramBody3D } from './HologramBody3D';
import { QuickStatsOverlay } from './QuickStatsOverlay';

interface AstronautWorkspaceProps {
  astronauts: AstronautRecord[];
  activeAstronaut: AstronautRecord;
  activeSpacecraft: SpacecraftRecord | null;
  checklist: DailyChecklistRecord | null;
  reports: MedicalReportRecord[];
  currentUserUid: string;
  ownedAstronautId: string | null;
  isAdmin: boolean;
  onSelectAstronaut: (astronautId: string) => void;
  onSaveChecklist: (payload: {
    habits: Record<string, boolean>;
    mood: AstronautMood;
    fatigue: number;
    stress: number;
    sorenessNote: string;
    logReportNote: boolean;
    submitVitals?: boolean;
    targetTime?: string;
  }) => Promise<SaveChecklistResult | null>;
  onUpdateVitalsTargetTime: (targetTime: string) => Promise<void>;
  onSimulateMissedDay: () => Promise<void>;
  onSimulateNextDay: () => Promise<{ missed: boolean }>;
  onReportSoreness: (
    zoneId: AnatomicalZoneId,
    level: 'caution' | 'critical',
    note: string
  ) => Promise<void>;
  onResolveAnomaly: (zoneId: AnatomicalZoneId, note: string) => Promise<void>;
  onTriggerScenario: (
    scenario: 'solar_spike' | 'sans_fluid' | 'cardio_strain' | 'restore_nominal'
  ) => Promise<void>;
}

const MOOD_OPTIONS: AstronautMood[] = [
  'Focused',
  'Calm',
  'Elevated Strain',
  'Fatigued',
  'Recovering',
];

export const AstronautWorkspace: React.FC<AstronautWorkspaceProps> = ({
  astronauts,
  activeAstronaut,
  activeSpacecraft,
  checklist,
  reports,
  currentUserUid,
  ownedAstronautId,
  isAdmin,
  onSelectAstronaut,
  onSaveChecklist,
  onUpdateVitalsTargetTime,
  onSimulateMissedDay,
  onSimulateNextDay,
  onReportSoreness,
  onResolveAnomaly,
  onTriggerScenario,
}) => {
  const [checklistTab, setChecklistTab] = useState<'today' | 'reports' | 'simulate'>('today');
  const [mobileTab, setMobileTab] = useState<'atlas' | 'checklist' | 'vitals' | 'action'>('atlas');
  const [selectedZoneId, setSelectedZoneId] = useState<AnatomicalZoneId | null>(null);
  const [autoRotate, setAutoRotate] = useState(false);
  const [resetTrigger, setResetTrigger] = useState(0);

  const [habits, setHabits] = useState<Record<string, boolean>>({});
  const [mood, setMood] = useState<AstronautMood>(activeAstronaut.mood);
  const [fatigue, setFatigue] = useState<number>(activeAstronaut.fatigue);
  const [stress, setStress] = useState<number>(activeAstronaut.stress);
  const [sorenessNote, setSorenessNote] = useState('');
  const [targetTimeInput, setTargetTimeInput] = useState<string>(() =>
    normalizeTargetTime(activeAstronaut.vitalsTracking?.targetTime)
  );
  const [savingTime, setSavingTime] = useState(false);
  const [savingChecklist, setSavingChecklist] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [simFeedback, setSimFeedback] = useState<string | null>(null);
  const [clockTick, setClockTick] = useState<Date>(() => new Date());

  const canEdit = activeAstronaut.ownerUid === currentUserUid || isAdmin;

  useEffect(() => {
    const id = window.setInterval(() => setClockTick(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    setTargetTimeInput(normalizeTargetTime(activeAstronaut.vitalsTracking?.targetTime));
  }, [activeAstronaut.id, activeAstronaut.vitalsTracking?.targetTime]);

  useEffect(() => {
    if (checklist) {
      setHabits(checklist.habits ?? {});
      setMood(checklist.mood);
      setFatigue(checklist.fatigue);
      setStress(checklist.stress);
      setSorenessNote(checklist.sorenessNote ?? '');
    } else {
      setHabits({});
      setMood(activeAstronaut.mood);
      setFatigue(activeAstronaut.fatigue);
      setStress(activeAstronaut.stress);
      setSorenessNote('');
    }
  }, [
    checklist,
    activeAstronaut.id,
    activeAstronaut.mood,
    activeAstronaut.fatigue,
    activeAstronaut.stress,
  ]);

  // Auto-select first flagged zone when switching astronaut if an alert exists
  useEffect(() => {
    const flagged = (Object.keys(activeAstronaut.zoneStatuses) as AnatomicalZoneId[]).find(
      (z) => activeAstronaut.zoneStatuses[z]?.severity !== 'nominal'
    );
    setSelectedZoneId(flagged ?? null);
  }, [activeAstronaut.id]);

  const crewOnCraft = astronauts.filter(
    (a) => a.spacecraftId === activeAstronaut.spacecraftId
  );
  const loggedInCount = crewOnCraft.filter((a) => a.loggedInToday).length;

  const completedHabits = BLUEPRINT_HABITS.filter((h) => Boolean(habits[h.id])).length;
  const checklistPct = Math.round((completedHabits / BLUEPRINT_HABITS.length) * 100);

  const activeAlerts = (Object.keys(activeAstronaut.zoneStatuses) as AnatomicalZoneId[])
    .filter((z) => activeAstronaut.zoneStatuses[z]?.severity !== 'nominal')
    .map((z) => ({
      zoneId: z,
      severity: activeAstronaut.zoneStatuses[z].severity,
      label: NASA_ZONE_PROTOCOLS[z].label,
    }));

  const effectiveTrackingInput = {
    ...activeAstronaut.vitalsTracking,
    targetTime: normalizeTargetTime(targetTimeInput),
  };
  const { tracking: vitalsState } = evaluateMissedDays(effectiveTrackingInput, clockTick);
  const rewardPreview = getTodayRewardPreview(effectiveTrackingInput, clockTick);
  const savedTargetTime = normalizeTargetTime(activeAstronaut.vitalsTracking?.targetTime);
  const targetTimeDirty = targetTimeInput !== savedTargetTime;

  const handleToggleHabit = async (habitId: string) => {
    if (!canEdit) return;
    const prevHabits = habits;
    const nextHabits = { ...habits, [habitId]: !habits[habitId] };
    setHabits(nextHabits);
    setSavingChecklist(true);
    try {
      await onSaveChecklist({
        habits: nextHabits,
        mood,
        fatigue,
        stress,
        sorenessNote,
        logReportNote: false,
        submitVitals: false,
      });
    } catch (err) {
      setHabits(prevHabits);
      setSaveMessage(err instanceof Error ? err.message : 'Unable to save habit.');
    } finally {
      setSavingChecklist(false);
    }
  };

  const handleSaveTargetTime = async () => {
    if (!canEdit) return;
    setSavingTime(true);
    try {
      const normalized = normalizeTargetTime(targetTimeInput);
      setTargetTimeInput(normalized);
      await onUpdateVitalsTargetTime(normalized);
      setSaveMessage(`Morning target set to ${normalized}`);
      window.setTimeout(() => setSaveMessage(null), 3000);
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Unable to update target time.');
    } finally {
      setSavingTime(false);
    }
  };

  const handleSubmitCheckIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSavingChecklist(true);
    setSaveMessage(null);
    try {
      const result = await onSaveChecklist({
        habits,
        mood,
        fatigue,
        stress,
        sorenessNote,
        logReportNote: true,
        submitVitals: true,
        targetTime: normalizeTargetTime(targetTimeInput),
      });
      if (result?.awardedNow) {
        const label =
          result.outcome === 'on_time'
            ? 'On time'
            : result.outcome === 'delayed_1h'
              ? '1h delay'
              : '>1h late';
        setSaveMessage(
          `${label}: +${result.pointsDelta} pts · Streak ${result.streak}d`
        );
      } else {
        setSaveMessage('Today’s vitals updated');
      }
      window.setTimeout(() => setSaveMessage(null), 4000);
    } catch (err) {
      setSaveMessage(err instanceof Error ? err.message : 'Unable to submit vitals.');
    } finally {
      setSavingChecklist(false);
    }
  };

  const handleScenarioClick = async (
    scenario: 'solar_spike' | 'sans_fluid' | 'cardio_strain' | 'restore_nominal'
  ) => {
    if (!canEdit) return;
    setSimulating(true);
    setSimFeedback(null);
    try {
      await onTriggerScenario(scenario);
      if (scenario === 'solar_spike') setSelectedZoneId('abdominal_metabolic');
      else if (scenario === 'sans_fluid') setSelectedZoneId('cranial_ocular');
      else if (scenario === 'cardio_strain') setSelectedZoneId('cardiopulmonary');
      else setSelectedZoneId(null);
    } catch (err) {
      setSimFeedback(err instanceof Error ? err.message : 'Simulation update failed.');
    } finally {
      setSimulating(false);
    }
  };

  const handleSimulateNextDay = async () => {
    if (!canEdit) return;
    setSimulating(true);
    setSimFeedback(null);
    try {
      const { missed } = await onSimulateNextDay();
      setSimFeedback(
        missed
          ? 'No vitals logged for prior day: -10 pts · Streak reset to 0 · Base 20 pts'
          : 'Calendar advanced +1 day: today’s vitals slot unlocked'
      );
    } catch (err) {
      setSimFeedback(err instanceof Error ? err.message : 'Unable to advance simulated day.');
    } finally {
      setSimulating(false);
    }
  };

  const handleSimulateMissedDay = async () => {
    if (!canEdit) return;
    setSimulating(true);
    setSimFeedback(null);
    try {
      await onSimulateMissedDay();
      setSimFeedback('Missed day applied: -10 pts · Streak reset to 0 · Next on-time = 20 pts');
    } catch (err) {
      setSimFeedback(err instanceof Error ? err.message : 'Unable to simulate missed day.');
    } finally {
      setSimulating(false);
    }
  };

  /* Top-Left Window: Checklist Today (Fatigue/Stress, Mood, Vitals, Blueprint Habits, Reports, Simulator) */
  const checklistPanel = (
    <section
      aria-label="Checklist Today"
      className="retro-window flex-1 flex flex-col min-h-0 overflow-hidden pointer-events-auto"
    >
      <div className="px-3.5 py-2 bg-[#DDD6FE] border-b-2 border-[#1E2433] flex items-center justify-between gap-2 shrink-0">
        <span
          className="text-xs font-bold tracking-wide text-[#1E2433] truncate"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Checklist Today
        </span>
        <span className="font-mono text-[11px] font-bold tabular-nums text-[#5B4CE0] shrink-0">
          {completedHabits}/{BLUEPRINT_HABITS.length} ({checklistPct}%)
        </span>
      </div>

      {!canEdit && ownedAstronautId && (
        <div className="px-3.5 py-1.5 border-b-[1.5px] border-[#1E2433] bg-[#FEF9C3] flex items-center justify-between gap-2 text-xs shrink-0">
          <span className="text-[#1E2433] font-medium truncate">
            Inspecting {activeAstronaut.name} (Read-Only)
          </span>
          <button
            type="button"
            onClick={() => onSelectAstronaut(ownedAstronautId)}
            className="retro-btn px-2 py-0.5 rounded bg-[#9AEAD4] text-[#1E2433] font-semibold text-[11px] whitespace-nowrap shrink-0"
          >
            My Profile
          </button>
        </div>
      )}

      {/* Compact Section Switcher */}
      <div className="px-3 py-2 border-b-[1.5px] border-[#1E2433]/20 bg-[#FAF8FC] shrink-0">
        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#EFEAF5] border-[1.5px] border-[#1E2433]">
          <button
            type="button"
            onClick={() => setChecklistTab('today')}
            className={`inline-flex items-center justify-center gap-1 py-2 sm:py-1 px-2 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
              checklistTab === 'today'
                ? 'bg-[#9AEAD4] text-[#1E2433] border border-[#1E2433]'
                : 'text-[#475569] hover:text-[#1E2433]'
            }`}
          >
            <CheckSquare className="w-3 h-3 shrink-0" />
            Today
          </button>
          <button
            type="button"
            onClick={() => setChecklistTab('reports')}
            className={`inline-flex items-center justify-center gap-1 py-2 sm:py-1 px-2 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
              checklistTab === 'reports'
                ? 'bg-[#BAE6FD] text-[#1E2433] border border-[#1E2433]'
                : 'text-[#475569] hover:text-[#1E2433]'
            }`}
          >
            <ClipboardList className="w-3 h-3 shrink-0" />
            Reports ({reports.length})
          </button>
          <button
            type="button"
            onClick={() => setChecklistTab('simulate')}
            className={`inline-flex items-center justify-center gap-1 py-2 sm:py-1 px-2 rounded text-[11px] font-semibold transition-colors whitespace-nowrap ${
              checklistTab === 'simulate'
                ? 'bg-[#FDE68A] text-[#1E2433] border border-[#1E2433]'
                : 'text-[#475569] hover:text-[#1E2433]'
            }`}
          >
            <Zap className="w-3 h-3 shrink-0" />
            Simulate
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto halo-scroll p-3.5 space-y-3.5 bg-[#FCFBFD]">
        {checklistTab === 'today' && (
          <>
            {/* Daily Morning Vitals Streak & Points */}
            <div className="pb-3 border-b-[1.5px] border-[#1E2433]/15 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[#1E2433]">
                  Daily Vitals Streak
                </span>
                <span className="font-mono text-[11px] tabular-nums text-[#475569]">
                  <strong className="text-[#5B4CE0]">{vitalsState.streak}d</strong>
                  <span className="text-[#94A3B8] mx-1" aria-hidden="true">
                    ·
                  </span>
                  <strong className="text-[#1E2433]">{vitalsState.points} pts</strong>
                  <span className="text-[#94A3B8] mx-1" aria-hidden="true">
                    ·
                  </span>
                  <strong className="text-[#047857]">+{rewardPreview.onTimePointsToday}</strong>
                  <span className="text-[#64748B]">/30</span>
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
                <label
                  htmlFor="vitals-target-time"
                  className="inline-flex items-center gap-1.5 text-[11px] text-[#475569] font-medium whitespace-nowrap"
                >
                  <Clock className="w-3.5 h-3.5 text-[#5B4CE0]" />
                  Morning target
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="vitals-target-time"
                    type="time"
                    value={targetTimeInput}
                    disabled={!canEdit}
                    onChange={(e) => setTargetTimeInput(e.target.value)}
                    className="font-mono tabular-nums text-xs px-2 py-1.5 sm:py-1 rounded border-[1.5px] border-[#1E2433] bg-white text-[#1E2433] disabled:opacity-60"
                  />
                  {canEdit && targetTimeDirty && (
                    <button
                      type="button"
                      disabled={savingTime}
                      onClick={handleSaveTargetTime}
                      className="retro-btn min-h-[36px] sm:min-h-0 px-2.5 sm:px-2 py-1 rounded bg-[#FDEFB2] text-[11px] font-semibold text-[#1E2433] whitespace-nowrap"
                    >
                      {savingTime ? '...' : 'Set'}
                    </button>
                  )}
                </div>
              </div>

              {rewardPreview.alreadySubmittedToday ? (
                <div className="text-[11px] leading-snug text-[#047857] font-medium">
                  ● Logged today at{' '}
                  <span className="font-mono tabular-nums">
                    {vitalsState.lastSubmissionTime || '—'}
                  </span>{' '}
                  ({vitalsState.lastPointsDelta >= 0 ? `+${vitalsState.lastPointsDelta}` : vitalsState.lastPointsDelta} pts) · Next on-time:{' '}
                  <span className="font-mono tabular-nums font-bold">
                    +{rewardPreview.onTimePointsToday} pts
                  </span>
                </div>
              ) : (
                <div
                  className={`text-[11px] leading-snug font-medium ${
                    rewardPreview.windowStatus === 'on_time'
                      ? 'text-[#047857]'
                      : rewardPreview.windowStatus === 'delayed_1h'
                        ? 'text-[#B45309]'
                        : 'text-[#BE123C]'
                  }`}
                >
                  {rewardPreview.windowStatus === 'on_time' && (
                    <>
                      ● On time (≤{' '}
                      <span className="font-mono tabular-nums">
                        {vitalsState.targetTime}
                      </span>
                      ): +{rewardPreview.onTimePointsToday} pts · Next becomes +
                      {rewardPreview.nextDayOnTimeIfOnTime} pts
                    </>
                  )}
                  {rewardPreview.windowStatus === 'delayed_1h' && (
                    <>
                      ▲ Within 1h grace (≤{' '}
                      <span className="font-mono tabular-nums">
                        {rewardPreview.graceCutoffTime}
                      </span>
                      ): +10 pts · Streak continues, no bonus step
                    </>
                  )}
                  {rewardPreview.windowStatus === 'late' && (
                    <>
                      ✖ Past 1h grace ({rewardPreview.graceCutoffTime}): +0 pts ·
                      Streak continues, no bonus step
                    </>
                  )}
                </div>
              )}

              {!rewardPreview.alreadySubmittedToday &&
                vitalsState.lastOutcome === 'missed' && (
                  <div className="text-[10px] text-[#BE123C] font-medium">
                    ▲ Missed prior day (-10 pts) · Streak &amp; reward reset to 20 pts
                  </div>
                )}
            </div>

            {/* Subjective Status: Fatigue / Stress, Mood, Autonomic Baseline */}
            <form onSubmit={handleSubmitCheckIn} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-[#1E2433] font-semibold">Fatigue</span>
                    <span className="font-mono font-bold tabular-nums text-[#5B4CE0]">
                      {fatigue}/10
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={fatigue}
                    disabled={!canEdit}
                    onChange={(e) => setFatigue(Number(e.target.value))}
                    className="w-full h-6 sm:h-auto accent-[#5B4CE0] cursor-pointer"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="text-[#1E2433] font-semibold">Stress</span>
                    <span className="font-mono font-bold tabular-nums text-[#5B4CE0]">
                      {stress}/10
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={10}
                    value={stress}
                    disabled={!canEdit}
                    onChange={(e) => setStress(Number(e.target.value))}
                    className="w-full h-6 sm:h-auto accent-[#5B4CE0] cursor-pointer"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 text-[11px] mb-1.5">
                  <span className="font-semibold text-[#1E2433]">Mood</span>
                  <span className="font-mono tabular-nums text-[#475569] truncate">
                    RHR {activeAstronaut.telemetry.restingHrBpm} bpm · HRV{' '}
                    {activeAstronaut.telemetry.hrvMs} ms
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {MOOD_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => setMood(opt)}
                      className={`px-2.5 py-1.5 sm:px-2 sm:py-1 rounded text-xs sm:text-[11px] font-semibold border-[1.5px] border-[#1E2433] transition-colors whitespace-nowrap ${
                        mood === opt
                          ? 'bg-[#DDD6FE] text-[#1E2433] shadow-[2px_2px_0px_#1E2433]'
                          : 'bg-white text-[#475569] hover:text-[#1E2433]'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <textarea
                  value={sorenessNote}
                  onChange={(e) => setSorenessNote(e.target.value)}
                  disabled={!canEdit}
                  rows={2}
                  maxLength={500}
                  placeholder="Daily check-in note, blood pressure / dizziness, or soreness..."
                  className="w-full rounded-md border-[1.5px] border-[#1E2433] bg-white px-2.5 py-1.5 text-xs text-[#1E2433] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#A78BFA]"
                />
                {canEdit && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <button
                      type="submit"
                      disabled={savingChecklist}
                      className="retro-btn w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3 py-1.5 rounded-md bg-[#9AEAD4] text-[#1E2433] font-bold text-xs sm:text-[11px] disabled:opacity-50 whitespace-nowrap"
                    >
                      {savingChecklist
                        ? 'Syncing...'
                        : rewardPreview.alreadySubmittedToday
                          ? 'Update Daily Vitals'
                          : 'Submit Daily Vitals'}
                    </button>
                    {saveMessage && (
                      <span className="text-[11px] font-semibold text-[#047857] truncate">
                        {saveMessage}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </form>

            {/* Blueprint Longevity Habits */}
            <div className="pt-3 border-t-[1.5px] border-[#1E2433]/15 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold text-[#1E2433]">Blueprint Longevity Stack</span>
                <span className="font-mono text-[#475569]">{checklistPct}%</span>
              </div>
              <div className="h-2 w-full rounded-full bg-white border-[1.5px] border-[#1E2433] overflow-hidden">
                <div
                  className="h-full bg-[#34D399] transition-all duration-300"
                  style={{ width: `${checklistPct}%` }}
                />
              </div>

              <div className="space-y-1.5">
                {BLUEPRINT_HABITS.map((habit) => {
                  const checked = Boolean(habits[habit.id]);
                  return (
                    <button
                      key={habit.id}
                      type="button"
                      disabled={!canEdit}
                      onClick={() => handleToggleHabit(habit.id)}
                      className={`w-full text-left p-2 rounded-md border-[1.5px] border-[#1E2433] transition-colors flex items-start gap-2 ${
                        checked
                          ? 'bg-[#D1FAE5] shadow-[2px_2px_0px_#1E2433]'
                          : 'bg-white hover:bg-[#FAF8FC]'
                      } disabled:opacity-70`}
                    >
                      {checked ? (
                        <CheckSquare className="w-3.5 h-3.5 text-[#047857] shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-3.5 h-3.5 text-[#64748B] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-[#1E2433] truncate">
                          {habit.title}
                        </div>
                        <div className="text-[10px] text-[#475569] leading-snug">
                          {habit.pillar} · {habit.detail}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {checklistTab === 'reports' && (
          <div className="space-y-2.5">
            <p className="text-[11px] text-[#475569]">
              Live log synced with Earth Command Center.
            </p>
            {reports.length === 0 ? (
              <p className="text-xs text-[#64748B] py-6 text-center">
                No incidents or check-in notes logged yet for {activeAstronaut.name}.
              </p>
            ) : (
              reports.map((rep) => {
                const badge =
                  rep.status === 'open'
                    ? 'text-[#B45309]'
                    : rep.status === 'resolved'
                      ? 'text-[#047857]'
                      : 'text-[#5B4CE0]';
                const statusText =
                  rep.status === 'open'
                    ? '▲ Open'
                    : rep.status === 'resolved'
                      ? '● Solved'
                      : '● Logged';

                return (
                  <article key={rep.id} className="retro-card p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`font-bold ${badge}`}>{statusText}</span>
                      <span className="font-mono tabular-nums text-[#64748B]">
                        {new Date(rep.createdAtMs).toISOString().slice(11, 16)} UTC
                      </span>
                    </div>
                    <h4 className="text-xs font-bold text-[#1E2433]">{rep.title}</h4>
                    <p className="text-[11px] text-[#334155] leading-relaxed">{rep.detail}</p>
                    <div className="text-[10px] text-[#64748B]">Source: {rep.authorName}</div>
                  </article>
                );
              })
            )}
          </div>
        )}

        {checklistTab === 'simulate' && (
          <div className="space-y-3">
            <p className="text-[11px] text-[#475569]">
              Trigger orbital sensor anomalies to preview live 3D caution/critical highlighting and NASA actions.
            </p>
            {canEdit ? (
              <>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={() => handleScenarioClick('sans_fluid')}
                    className="retro-btn min-h-[44px] sm:min-h-0 px-3 py-2 rounded-md bg-[#FEF3C7] text-[#1E2433] text-xs font-semibold text-left"
                  >
                    ▲ SANS Fluid Shift (Cranial &amp; Ocular)
                  </button>
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={() => handleScenarioClick('solar_spike')}
                    className="retro-btn min-h-[44px] sm:min-h-0 px-3 py-2 rounded-md bg-[#FFE4E6] text-[#1E2433] text-xs font-semibold text-left"
                  >
                    ✖ Solar Flux Spike (Abdominal &amp; Radiation)
                  </button>
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={() => handleScenarioClick('cardio_strain')}
                    className="retro-btn min-h-[44px] sm:min-h-0 px-3 py-2 rounded-md bg-[#FFE4E6] text-[#1E2433] text-xs font-semibold text-left"
                  >
                    ✖ Oura HRV Drop (Cardiopulmonary)
                  </button>
                  <button
                    type="button"
                    disabled={simulating}
                    onClick={() => handleScenarioClick('restore_nominal')}
                    className="retro-btn min-h-[44px] sm:min-h-0 px-3 py-2 rounded-md bg-[#D1FAE5] text-[#1E2433] text-xs font-semibold text-left"
                  >
                    ● Restore All Nominal
                  </button>
                </div>

                <div className="pt-3 border-t-[1.5px] border-[#1E2433]/15 space-y-2">
                  <div className="text-[11px] font-bold text-[#1E2433]">
                    Vitals Streak &amp; Points Testing
                  </div>
                  <p className="text-[10px] text-[#475569] leading-snug">
                    Advance the mission calendar by 1 day to test multi-day streak growth (+20 → +22 → +24 → +30) or simulate a missed day.
                  </p>
                  <div className="grid grid-cols-1 gap-2">
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={handleSimulateNextDay}
                      className="retro-btn min-h-[44px] sm:min-h-0 px-3 py-2 rounded-md bg-[#EDE7F6] text-[#1E2433] text-xs font-semibold text-left"
                    >
                      Advance Calendar +1 Day
                    </button>
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={handleSimulateMissedDay}
                      className="retro-btn min-h-[44px] sm:min-h-0 px-3 py-2 rounded-md bg-[#FFE4E6] text-[#1E2433] text-xs font-semibold text-left"
                    >
                      Simulate Missed Day (-10 pts · Reset Streak)
                    </button>
                  </div>
                  {simFeedback && (
                    <div className="text-[11px] font-medium text-[#5B4CE0]">
                      {simFeedback}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-[#64748B]">
                Switch back to your own astronaut profile to run telemetry simulations.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );

  /* Top-Right Window: X/Y Crew Logged + Health Rings */
  const crewLoggedPanel = (
    <section
      aria-label="Crew Logged In Status"
      className="retro-window shrink-0 lg:shrink flex flex-col lg:min-h-0 lg:max-h-[42%] lg:overflow-hidden pointer-events-auto"
    >
      <div className="px-3.5 py-2 bg-[#FDEFB2] border-b-2 border-[#1E2433] flex items-center justify-between gap-2 shrink-0">
        <span
          className="text-xs font-bold tracking-wide text-[#1E2433] truncate"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          {loggedInCount}/{crewOnCraft.length} Crew Logged
        </span>
        <span className="font-mono text-[11px] font-semibold text-[#5B4CE0] shrink-0">
          {activeSpacecraft?.missionCode ?? 'CREW'}
        </span>
      </div>

      <div className="lg:overflow-y-auto halo-scroll p-2.5 space-y-2 bg-[#FCFBFD]">
        {crewOnCraft.map((member) => {
          const isActive = member.id === activeAstronaut.id;
          return (
            <button
              key={member.id}
              type="button"
              onClick={() => onSelectAstronaut(member.id)}
              className={`w-full min-h-[52px] text-left px-3 py-2 rounded-lg border-[1.5px] border-[#1E2433] transition-all flex items-center justify-between gap-2.5 ${
                isActive
                  ? 'bg-[#EDE7F6] shadow-[3px_3px_0px_#1E2433]'
                  : 'bg-white hover:bg-[#FAF8FC] shadow-[2px_2px_0px_#1E2433]'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#1E2433] truncate">{member.name}</div>
                <div className="text-[10px] text-[#475569] truncate">
                  {member.astronautCode} · {member.role}
                </div>
                <div className="text-[10px] mt-0.5 flex items-center gap-1.5">
                  <span
                    className={
                      member.loggedInToday
                        ? 'text-[#047857] font-semibold'
                        : 'text-[#B45309] font-semibold'
                    }
                  >
                    {member.loggedInToday ? '● Logged In' : '○ Pending'}
                  </span>
                  <span className="text-[#94A3B8]" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-[#475569] truncate">{member.mood}</span>
                </div>
              </div>
              <CircularHealthRing score={member.healthScore} size={38} />
            </button>
          );
        })}
      </div>
    </section>
  );

  /* Bottom-Right Window: Action Panel (when clicking an organ/place, or calm prompt) */
  const actionPanel = selectedZoneId ? (
    <div className="pointer-events-auto flex-1 lg:flex-none min-h-0 max-h-full flex flex-col">
      <BodyDiagnosticPanel
        astronaut={activeAstronaut}
        spacecraft={activeSpacecraft}
        zoneId={selectedZoneId}
        checklistCompletionPct={checklistPct}
        canEdit={canEdit}
        onClose={() => setSelectedZoneId(null)}
        onReportSoreness={onReportSoreness}
        onResolveAnomaly={onResolveAnomaly}
      />
    </div>
  ) : (
    <section
      aria-label="Anatomical Action Panel"
      className="retro-window w-full overflow-hidden text-[#1E2433] pointer-events-auto"
    >
      <div className="px-3.5 py-2 bg-[#BAE6FD] border-b-2 border-[#1E2433] flex items-center justify-between gap-2">
        <span
          className="text-xs font-bold tracking-wide text-[#1E2433]"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Action · Body Protocol
        </span>
        <span className="text-[11px] font-semibold text-[#047857]">Command Synced</span>
      </div>

      <div className="p-3.5 bg-[#FCFBFD] space-y-3 text-xs">
        <p className="text-[#334155] leading-relaxed">
          Click any organ or region on the 3D human atlas to view NASA exercises, rest guidance, and message Earth Command.
        </p>

        {activeAlerts.length > 0 ? (
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold text-[#B45309]">
              Active Body Alerts ({activeAlerts.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeAlerts.map((alert) => (
                <button
                  key={alert.zoneId}
                  type="button"
                  onClick={() => setSelectedZoneId(alert.zoneId)}
                  className={`retro-btn px-2.5 py-1 rounded text-[11px] font-semibold whitespace-nowrap ${
                    alert.severity === 'critical'
                      ? 'bg-[#FECDD3] text-[#1E2433]'
                      : 'bg-[#FDE68A] text-[#1E2433]'
                  }`}
                >
                  {alert.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1E2433]/15 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-[#047857] font-semibold">
              <Activity className="w-3.5 h-3.5" />
              All 7 anatomical regions nominal
            </span>
            <button
              type="button"
              onClick={() => setSelectedZoneId('cardiopulmonary')}
              className="font-semibold text-[#5B4CE0] hover:underline whitespace-nowrap"
            >
              Inspect Thorax →
            </button>
          </div>
        )}
      </div>
    </section>
  );

  const handleSelectZone = (zoneId: AnatomicalZoneId) => {
    setSelectedZoneId(zoneId);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setMobileTab('action');
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col p-1.5 sm:p-3 halo-canvas-bg overflow-hidden">
      {/* Main Unified Workspace Frame matching the Sketch Layout */}
      <div className="retro-window flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Workspace Window Header */}
        <div className="px-2.5 sm:px-4 py-1.5 sm:py-2 bg-[#BAE6FD] border-b-2 border-[#1E2433] flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span
              className="text-[11px] sm:text-xs font-bold tracking-wide text-[#1E2433] truncate"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              <span className="lg:hidden">
                {mobileTab === 'atlas'
                  ? '3D Orbit Bay'
                  : mobileTab === 'checklist'
                    ? 'Daily Checklist'
                    : mobileTab === 'vitals'
                      ? 'Biometrics & Crew'
                      : 'Body Action'}
              </span>
              <span className="hidden lg:inline">
                Astronaut Telemetry Bay · {activeAstronaut.name} ({activeAstronaut.astronautCode})
              </span>
            </span>
            <span className="hidden md:inline text-[#64748B]" aria-hidden="true">
              |
            </span>
            <div className="hidden md:flex items-center gap-3 text-[11px] font-semibold shrink-0">
              <span className="text-[#047857]">● Nominal</span>
              <span className="text-[#B45309]">▲ Caution</span>
              <span className="text-[#BE123C]">✖ Critical</span>
            </div>
          </div>

          <div
            className={`${
              mobileTab === 'atlas' ? 'flex' : 'hidden lg:flex'
            } items-center gap-1.5 sm:gap-2 shrink-0`}
          >
            <button
              type="button"
              onClick={() => setAutoRotate((prev) => !prev)}
              className={`retro-btn min-h-[34px] sm:min-h-0 inline-flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 rounded text-[11px] sm:text-xs font-semibold whitespace-nowrap ${
                autoRotate
                  ? 'bg-[#9AEAD4] text-[#1E2433]'
                  : 'bg-[#FCFBFD] text-[#1E2433]'
              }`}
            >
              <RefreshCw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="hidden sm:inline">
                {autoRotate ? 'Orbiting' : 'Auto-Orbit'}
              </span>
              <span className="sm:hidden">{autoRotate ? 'Orbiting' : 'Orbit'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedZoneId(null);
                setResetTrigger((n) => n + 1);
              }}
              className="retro-btn min-h-[34px] sm:min-h-0 inline-flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 rounded bg-[#FCFBFD] text-[11px] sm:text-xs font-semibold text-[#1E2433] whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span>Reset</span>
              <span className="hidden sm:inline">View</span>
            </button>
          </div>
        </div>

        {/* Workspace Stage: 4-Corner Overlay on Desktop (lg+) | Single-Screen Tabbed Views on Mobile (< lg) */}
        <div className="flex-1 min-h-0 flex flex-col lg:block relative bg-[#F5EEF4] lg:bg-[#040711] overflow-hidden">
          {/* 3D Spaceship Observation Bay Stage: always mounted on lg+, active on mobile 'atlas' tab */}
          <div
            className={`${
              mobileTab === 'atlas' ? 'flex-1 min-h-0' : 'hidden'
            } lg:block lg:h-full w-full relative bg-[#040711]`}
          >
            <HologramBody3D
              zoneStatuses={activeAstronaut.zoneStatuses}
              selectedZoneId={selectedZoneId}
              onSelectZone={handleSelectZone}
              autoRotate={autoRotate}
              resetTrigger={resetTrigger}
              controlsPlacement="top-center"
            />

            {/* Mobile bottom bar over 3D canvas for active alerts or quick zone inspection */}
            <div className="lg:hidden absolute bottom-2.5 left-2.5 right-2.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
              <div className="pointer-events-auto retro-card bg-[#FCFBFD] px-3 py-1.5 text-[11px] font-semibold text-[#1E2433] flex items-center justify-between gap-2 w-full">
                {selectedZoneId ? (
                  <>
                    <span className="truncate">
                      Zone: <strong className="text-[#5B4CE0]">{NASA_ZONE_PROTOCOLS[selectedZoneId].label}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => setMobileTab('action')}
                      className="retro-btn px-2.5 py-1 rounded bg-[#9AEAD4] text-[#1E2433] font-bold text-[11px] whitespace-nowrap shrink-0"
                    >
                      View Action →
                    </button>
                  </>
                ) : activeAlerts.length > 0 ? (
                  <>
                    <span className="text-[#B45309] truncate">
                      ▲ {activeAlerts.length} active alert{activeAlerts.length > 1 ? 's' : ''} — tap body or view
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedZoneId(activeAlerts[0].zoneId);
                        setMobileTab('action');
                      }}
                      className="retro-btn px-2.5 py-1 rounded bg-[#FDE68A] text-[#1E2433] font-bold text-[11px] whitespace-nowrap shrink-0"
                    >
                      Inspect →
                    </button>
                  </>
                ) : (
                  <span className="text-[#475569] truncate">
                    Drag to orbit · Pinch to zoom · Tap any organ
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Mobile Scrollable Tab Contents (< lg) */}
          {mobileTab === 'checklist' && (
            <div className="lg:hidden flex-1 min-h-0 overflow-hidden p-2 flex flex-col">
              {checklistPanel}
            </div>
          )}

          {mobileTab === 'vitals' && (
            <div className="lg:hidden flex-1 min-h-0 overflow-y-auto halo-scroll p-2 space-y-2.5">
              <QuickStatsOverlay
                telemetry={activeAstronaut.telemetry}
                astronautName={activeAstronaut.name}
              />
              {crewLoggedPanel}
            </div>
          )}

          {mobileTab === 'action' && (
            <div className="lg:hidden flex-1 min-h-0 overflow-hidden p-2 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileTab('atlas')}
                  className="retro-btn min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#FDEFB2] text-xs font-semibold text-[#1E2433]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to 3D Bay
                </button>
                <span className="text-[11px] font-mono text-[#475569] truncate">
                  {activeAstronaut.astronautCode}
                </span>
              </div>

              {/* Quick 7-Zone Picker on mobile so every region is reachable by tap */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 halo-scroll shrink-0">
                {(Object.keys(NASA_ZONE_PROTOCOLS) as AnatomicalZoneId[]).map((zId) => {
                  const sev = activeAstronaut.zoneStatuses[zId]?.severity ?? 'nominal';
                  const active = selectedZoneId === zId;
                  return (
                    <button
                      key={zId}
                      type="button"
                      onClick={() => setSelectedZoneId(zId)}
                      className={`retro-btn min-h-[36px] px-2.5 py-1.5 rounded text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#DDD6FE] text-[#1E2433]'
                          : sev === 'critical'
                            ? 'bg-[#FECDD3] text-[#1E2433]'
                            : sev === 'caution'
                              ? 'bg-[#FDE68A] text-[#1E2433]'
                              : 'bg-white text-[#334155]'
                      }`}
                    >
                      {NASA_ZONE_PROTOCOLS[zId].label.split(' (')[0]}
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {actionPanel}
              </div>
            </div>
          )}

          {/* Desktop 4-Corner Floating Flanks (lg+ ONLY) */}
          <div className="hidden lg:flex lg:absolute lg:top-3 lg:bottom-3 lg:left-3 lg:w-[340px] xl:w-[360px] z-10 flex-col justify-between gap-3 pointer-events-none">
            {checklistPanel}
            <div className="shrink-0 pointer-events-auto">
              <QuickStatsOverlay
                telemetry={activeAstronaut.telemetry}
                astronautName={activeAstronaut.name}
              />
            </div>
          </div>

          <div className="hidden lg:flex lg:absolute lg:top-3 lg:bottom-3 lg:right-3 lg:w-[330px] xl:w-[365px] z-20 flex-col justify-between gap-3 pointer-events-none">
            {crewLoggedPanel}
            <div className="min-h-0 lg:flex-1 flex flex-col justify-end">
              {actionPanel}
            </div>
          </div>
        </div>

        {/* Mobile Thumb Navigation Bar (< lg) */}
        <nav
          aria-label="Astronaut Mobile Workspace Sections"
          className="lg:hidden shrink-0 grid grid-cols-4 border-t-2 border-[#1E2433] bg-[#FCFBFD] pb-[env(safe-area-inset-bottom)]"
        >
          <button
            type="button"
            onClick={() => setMobileTab('atlas')}
            className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 text-[11px] font-bold transition-colors border-r border-[#1E2433]/15 ${
              mobileTab === 'atlas'
                ? 'bg-[#9AEAD4] text-[#1E2433]'
                : 'text-[#475569] hover:text-[#1E2433]'
            }`}
          >
            <Compass className="w-4 h-4" />
            <span>3D Bay</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('checklist')}
            className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 text-[11px] font-bold transition-colors border-r border-[#1E2433]/15 ${
              mobileTab === 'checklist'
                ? 'bg-[#DDD6FE] text-[#1E2433]'
                : 'text-[#475569] hover:text-[#1E2433]'
            }`}
          >
            <CheckSquare className="w-4 h-4" />
            <span>Checklist</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('vitals')}
            className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 text-[11px] font-bold transition-colors border-r border-[#1E2433]/15 ${
              mobileTab === 'vitals'
                ? 'bg-[#FDEFB2] text-[#1E2433]'
                : 'text-[#475569] hover:text-[#1E2433]'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Stats</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('action')}
            className={`min-h-[50px] flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 text-[11px] font-bold transition-colors ${
              mobileTab === 'action'
                ? 'bg-[#BAE6FD] text-[#1E2433]'
                : 'text-[#475569] hover:text-[#1E2433]'
            }`}
          >
            <Stethoscope className="w-4 h-4" />
            <span>
              Action{activeAlerts.length > 0 ? ` (${activeAlerts.length})` : ''}
            </span>
          </button>
        </nav>
      </div>
    </div>
  );
};
