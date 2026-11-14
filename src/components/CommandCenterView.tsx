import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Eye,
  RotateCcw,
  Rocket,
  Send,
  ShieldAlert,
  Users,
  Zap,
} from 'lucide-react';
import { BLUEPRINT_HABITS, NASA_ZONE_PROTOCOLS } from '../data/nasaProtocols';
import { getTodayDateKey } from '../data/seedFleet';
import { isDemoModeEnabled } from '../firebase';
import { SimulationScenarioType } from '../services/backendAdapter';
import {
  fetchSpacecraftDetail,
  RawSpacecraftDetailPayload,
} from '../services/backendApi';
import {
  subscribeChecklist,
  subscribeReports,
} from '../services/haloService';
import {
  AnatomicalZoneId,
  AstronautRecord,
  DailyChecklistRecord,
  MedicalReportRecord,
  SpacecraftRecord,
} from '../types/halo';
import { BodyDiagnosticPanel } from './BodyDiagnosticPanel';
import { CircularHealthRing } from './CircularHealthRing';
import { HologramBody3D } from './HologramBody3D';
import { QuickStatsOverlay } from './QuickStatsOverlay';

interface CommandCenterViewProps {
  spacecrafts: SpacecraftRecord[];
  astronauts: AstronautRecord[];
  currentUserUid: string;
  isAdmin: boolean;
  onResolveAnomaly: (
    astronaut: AstronautRecord,
    zoneId: AnatomicalZoneId,
    habits: Record<string, boolean>,
    note: string
  ) => Promise<{ resolved: boolean; message: string } | void>;
  onSendDirective: (
    astronautId: string,
    title: string,
    detail: string,
    zoneId?: string
  ) => Promise<void>;
  onReportSoreness: (
    astronaut: AstronautRecord,
    zoneId: AnatomicalZoneId,
    level: 'caution' | 'critical',
    habits: Record<string, boolean>,
    note: string
  ) => Promise<void>;
  onTriggerScenario?: (
    astronaut: AstronautRecord,
    scenario: SimulationScenarioType
  ) => Promise<void>;
}

export const CommandCenterView: React.FC<CommandCenterViewProps> = ({
  spacecrafts,
  astronauts,
  currentUserUid,
  isAdmin,
  onResolveAnomaly,
  onSendDirective,
  onReportSoreness,
  onTriggerScenario,
}) => {
  const demoMode = isDemoModeEnabled();
  const [selectedSpacecraftId, setSelectedSpacecraftId] = useState<string>('all');
  const [spacecraftDetail, setSpacecraftDetail] = useState<RawSpacecraftDetailPayload | null>(null);
  const [mirrorAstronautId, setMirrorAstronautId] = useState<string | null>(null);
  const [mobileMirrorTab, setMobileMirrorTab] = useState<'mirror' | 'action' | 'log' | 'stats'>('mirror');
  const [mirrorChecklist, setMirrorChecklist] = useState<DailyChecklistRecord | null>(null);
  const [mirrorReports, setMirrorReports] = useState<MedicalReportRecord[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<AnatomicalZoneId | null>(null);

  const [directiveTitle, setDirectiveTitle] = useState('');
  const [directiveDetail, setDirectiveDetail] = useState('');
  const [sendingDirective, setSendingDirective] = useState(false);
  const [directiveError, setDirectiveError] = useState<string | null>(null);
  const [directiveSuccess, setDirectiveSuccess] = useState<string | null>(null);

  const [simBusy, setSimBusy] = useState(false);

  const mirrorAstronaut = astronauts.find((a) => a.id === mirrorAstronautId) ?? null;

  // Spacecraft drill-down: fetch GET /api/spacecraft/:id in demo mode when a spacecraft is selected
  useEffect(() => {
    if (!demoMode || selectedSpacecraftId === 'all') {
      setSpacecraftDetail(null);
      return;
    }

    let cancelled = false;
    const loadDetail = async () => {
      try {
        const detail = await fetchSpacecraftDetail(selectedSpacecraftId);
        if (!cancelled) {
          setSpacecraftDetail(detail);
        }
      } catch {
        // Handled by global connection banner
      }
    };

    void loadDetail();
    const timer = setInterval(() => {
      void loadDetail();
    }, 5000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [demoMode, selectedSpacecraftId, astronauts]);

  useEffect(() => {
    if (!mirrorAstronautId) {
      setMirrorChecklist(null);
      setMirrorReports([]);
      setSelectedZoneId(null);
      setMobileMirrorTab('mirror');
      setDirectiveError(null);
      setDirectiveSuccess(null);
      return;
    }

    const today = getTodayDateKey();
    const unsubCheck = subscribeChecklist(
      mirrorAstronautId,
      today,
      setMirrorChecklist,
      (err) => setDirectiveError(err.message)
    );
    const unsubRep = subscribeReports(
      mirrorAstronautId,
      setMirrorReports,
      (err) => setDirectiveError(err.message)
    );

    const ast = astronauts.find((a) => a.id === mirrorAstronautId);
    if (ast) {
      const flagged = (Object.keys(ast.zoneStatuses) as AnatomicalZoneId[]).find(
        (z) => ast.zoneStatuses[z]?.severity !== 'nominal'
      );
      setSelectedZoneId(flagged ?? null);
    }

    return () => {
      unsubCheck();
      unsubRep();
    };
  }, [mirrorAstronautId]);

  const filteredAstronauts =
    selectedSpacecraftId === 'all'
      ? astronauts
      : astronauts.filter((a) => a.spacecraftId === selectedSpacecraftId);

  const totalLoggedIn = filteredAstronauts.filter((a) => a.loggedInToday).length;
  const totalCritical = filteredAstronauts.filter((a) =>
    Object.values(a.zoneStatuses).some((z) => z.severity === 'critical')
  ).length;
  const totalCaution = filteredAstronauts.filter((a) =>
    Object.values(a.zoneStatuses).some((z) => z.severity === 'caution')
  ).length;
  const fleetAvgScore =
    filteredAstronauts.length > 0
      ? Math.round(
          (filteredAstronauts.reduce((sum, a) => sum + a.healthScore, 0) /
            filteredAstronauts.length) *
            10
        ) / 10
      : 0;

  const getSpacecraft = (scId: string) => spacecrafts.find((s) => s.id === scId) ?? null;

  const handleDirectiveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mirrorAstronaut || !directiveTitle.trim() || !directiveDetail.trim()) return;
    setSendingDirective(true);
    setDirectiveError(null);
    setDirectiveSuccess(null);
    try {
      await onSendDirective(
        mirrorAstronaut.id,
        directiveTitle.trim(),
        directiveDetail.trim(),
        selectedZoneId ?? 'all'
      );
      setDirectiveTitle('');
      setDirectiveDetail('');
      setDirectiveSuccess('Earth directive transmitted and logged in astronaut mirror.');
    } catch (err) {
      setDirectiveError(err instanceof Error ? err.message : 'Unable to send directive.');
    } finally {
      setSendingDirective(false);
    }
  };

  const handleCommandScenario = async (
    targetAstronaut: AstronautRecord | undefined,
    scenario: SimulationScenarioType
  ) => {
    if (!onTriggerScenario || !targetAstronaut) return;
    setSimBusy(true);
    try {
      await onTriggerScenario(targetAstronaut, scenario);
    } finally {
      setSimBusy(false);
    }
  };

  if (mirrorAstronaut) {
    const mirrorSpacecraft = getSpacecraft(mirrorAstronaut.spacecraftId);
    const habits = mirrorChecklist?.habits ?? {};
    const doneHabits = BLUEPRINT_HABITS.filter((h) => Boolean(habits[h.id]));
    const pendingHabits = BLUEPRINT_HABITS.filter((h) => !habits[h.id]);
    const checklistPct = Math.round((doneHabits.length / BLUEPRINT_HABITS.length) * 100);
    const canEdit = mirrorAstronaut.ownerUid === currentUserUid || isAdmin;

    const openProblems = mirrorReports.filter((r) => r.status === 'open');
    const solvedProblems = mirrorReports.filter((r) => r.status === 'resolved');
    const nonGreenParts = (mirrorAstronaut.bodyParts || []).filter((p) => p.status !== 'green');

    const psychologicalReadout =
      mirrorAstronaut.stress >= 7 || mirrorAstronaut.fatigue >= 7
        ? {
            label: '▲ Elevated Cognitive & Physiological Load',
            tone: 'text-[#B45309]',
            summary:
              'High fatigue or stress score indicates reduced autonomic recovery reserve. Recommend lightening EVA workload and enforcing Blueprint wind-down.',
          }
        : {
            label: '● Stable Psychological & Autonomic Readiness',
            tone: 'text-[#047857]',
            summary:
              'Mood, fatigue, and stress ratings align with healthy mission cadence and Oura HRV baselines.',
          };

    return (
      <div className="flex-1 min-h-0 flex flex-col halo-canvas-bg overflow-hidden">
        {/* Mirror Header Strip */}
        <div className="shrink-0 px-3 sm:px-5 py-2 sm:py-2.5 border-b-2 border-[#1E2433] bg-[#FCFBFD] flex flex-wrap items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <button
              type="button"
              onClick={() => setMirrorAstronautId(null)}
              className="retro-btn inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-md bg-[#FDEFB2] text-xs font-semibold text-[#1E2433] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="sm:hidden">Fleet</span>
              <span className="hidden sm:inline">Back to Fleet</span>
            </button>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#475569]">
                <span className="font-mono font-bold text-[#5B4CE0]">
                  READ-ONLY LIVE MIRROR (GET /api/astronaut/{mirrorAstronaut.id}/mirror)
                </span>
                <span>·</span>
                <span className="font-mono font-semibold text-[#1E2433]">
                  ID #{mirrorAstronaut.id} ({mirrorAstronaut.astronautCode})
                </span>
                <span>·</span>
                <span className="truncate">{mirrorSpacecraft?.name}</span>
                {mirrorAstronaut.missionDay !== undefined && (
                  <>
                    <span>·</span>
                    <span className="font-mono">
                      Day {mirrorAstronaut.missionDay}
                      {mirrorAstronaut.elapsedTime ? ` (${mirrorAstronaut.elapsedTime})` : ''}
                    </span>
                  </>
                )}
              </div>
              <h2
                className="text-sm sm:text-base font-bold text-[#1E2433] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {mirrorAstronaut.name}
                <span className="hidden sm:inline"> — {mirrorAstronaut.role}</span>
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 text-xs shrink-0">
            <span className="hidden md:inline text-[#475569]">
              Mood: <strong className="text-[#1E2433]">{mirrorAstronaut.mood}</strong>
            </span>
            <span className="hidden md:inline text-[#94A3B8]">·</span>
            <span className="hidden sm:inline font-mono tabular-nums font-semibold text-[#1E2433]">
              Fatigue {mirrorAstronaut.fatigue}/10
            </span>
            <span className="hidden sm:inline text-[#94A3B8]">·</span>
            <span className="hidden sm:inline font-mono tabular-nums font-semibold text-[#1E2433]">
              Stress {mirrorAstronaut.stress}/10
            </span>
            {mirrorAstronaut.diagnosisPenalty ? (
              <span className="px-2 py-0.5 rounded bg-[#FECDD3] border border-[#1E2433] font-mono text-[11px] font-bold text-[#9F1239]">
                Penalty -{mirrorAstronaut.diagnosisPenalty}
              </span>
            ) : null}
            {mirrorAstronaut.capApplied ? (
              <span className="hidden xl:inline px-2 py-0.5 rounded bg-[#FDE68A] border border-[#1E2433] font-mono text-[11px] font-bold text-[#92400E]">
                {mirrorAstronaut.capApplied}
              </span>
            ) : null}
            <CircularHealthRing score={mirrorAstronaut.healthScore} size={36} />
          </div>
        </div>

        {/* Mobile Mirror View Switcher (< lg) */}
        <div className="lg:hidden shrink-0 px-2.5 py-2 bg-[#EFEAF5] border-b-[1.5px] border-[#1E2433] grid grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={() => setMobileMirrorTab('mirror')}
            className={`min-h-[40px] rounded text-[11px] font-bold border-[1.5px] transition-colors ${
              mobileMirrorTab === 'mirror'
                ? 'bg-[#BAE6FD] text-[#1E2433] border-[#1E2433] shadow-[2px_2px_0px_#1E2433]'
                : 'bg-white text-[#475569] border-transparent'
            }`}
          >
            3D Mirror
          </button>
          <button
            type="button"
            onClick={() => setMobileMirrorTab('action')}
            className={`min-h-[40px] rounded text-[11px] font-bold border-[1.5px] transition-colors ${
              mobileMirrorTab === 'action'
                ? 'bg-[#FECDD3] text-[#1E2433] border-[#1E2433] shadow-[2px_2px_0px_#1E2433]'
                : 'bg-white text-[#475569] border-transparent'
            }`}
          >
            Action
          </button>
          <button
            type="button"
            onClick={() => setMobileMirrorTab('log')}
            className={`min-h-[40px] rounded text-[11px] font-bold border-[1.5px] transition-colors ${
              mobileMirrorTab === 'log'
                ? 'bg-[#DDD6FE] text-[#1E2433] border-[#1E2433] shadow-[2px_2px_0px_#1E2433]'
                : 'bg-white text-[#475569] border-transparent'
            }`}
          >
            Surgeon Log
          </button>
          <button
            type="button"
            onClick={() => setMobileMirrorTab('stats')}
            className={`min-h-[40px] rounded text-[11px] font-bold border-[1.5px] transition-colors ${
              mobileMirrorTab === 'stats'
                ? 'bg-[#BFF3E0] text-[#1E2433] border-[#1E2433] shadow-[2px_2px_0px_#1E2433]'
                : 'bg-white text-[#475569] border-transparent'
            }`}
          >
            Stats
          </button>
        </div>

        {/* Mirror Split: Left Command Report & Goals | Right Live 3D Hologram Mirror */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2 sm:gap-3 p-2 sm:p-3 overflow-hidden">
          <aside
            className={`retro-window w-full lg:w-[410px] shrink-0 flex-col overflow-hidden ${
              mobileMirrorTab === 'log' ? 'flex flex-1 min-h-0' : 'hidden lg:flex'
            }`}
          >
            <div className="px-3.5 py-2 bg-[#DDD6FE] border-b-2 border-[#1E2433] flex items-center justify-between shrink-0">
              <span
                className="text-xs font-bold tracking-wide text-[#1E2433]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Flight Surgeon Mirror Log · Read-Only
              </span>
              <div className="flex items-center gap-1.5" aria-hidden="true">
                <span className="w-2.5 h-2.5 border-[1.5px] border-[#1E2433] bg-[#FCFBFD]" />
                <span className="w-2.5 h-2.5 border-[1.5px] border-[#1E2433] bg-[#9AEAD4]" />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto halo-scroll p-4 space-y-5 bg-[#FCFBFD]">
              {/* Overall Condition Report & 16 Body Parts Summary */}
              <section className="retro-card p-3.5 bg-[#F8F6FC] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h3
                    className="text-xs font-bold uppercase tracking-wider text-[#1E2433]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Overall Condition Assessment
                  </h3>
                  <span className="font-mono text-xs font-bold tabular-nums text-[#5B4CE0]">
                    {mirrorAstronaut.healthScore}%
                  </span>
                </div>
                {mirrorAstronaut.capApplied && (
                  <div className="text-[11px] font-mono font-bold text-[#92400E] bg-[#FEF3C7] px-2 py-1 rounded border border-[#1E2433]/40">
                    {mirrorAstronaut.capApplied}
                  </div>
                )}
                <div className={`text-xs font-bold ${psychologicalReadout.tone}`}>
                  {psychologicalReadout.label}
                </div>
                <p className="text-xs text-[#334155] leading-relaxed">
                  {psychologicalReadout.summary}
                </p>

                {/* 16 Body Parts Mirror Summary */}
                <div className="pt-2 border-t border-[#1E2433]/15 space-y-1">
                  <div className="text-[11px] font-bold text-[#1E2433]">
                    16 Body-Part Status ({nonGreenParts.length} Non-Green / 16 Total):
                  </div>
                  {nonGreenParts.length === 0 ? (
                    <div className="text-[11px] font-semibold text-[#047857]">
                      ● All 16 anatomical body parts are green (nominal).
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {nonGreenParts.map((part) => (
                        <span
                          key={part.id}
                          className={`px-1.5 py-0.5 rounded border border-[#1E2433] text-[10px] font-bold ${
                            part.status === 'red'
                              ? 'bg-[#FECDD3] text-[#9F1239]'
                              : 'bg-[#FDE68A] text-[#92400E]'
                          }`}
                        >
                          {part.status === 'red' ? '✖' : '▲'} {part.id}:{part.status}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {mirrorChecklist?.sorenessNote && (
                  <p className="text-xs text-[#B45309] font-medium pt-1.5 border-t border-[#1E2433]/15">
                    Astronaut Note: &ldquo;{mirrorChecklist.sorenessNote}&rdquo;
                  </p>
                )}
              </section>

              {/* Blueprint Goals: Done vs Still Waiting */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3
                    className="text-xs font-bold uppercase tracking-wider text-[#1E2433]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Daily Checklist &amp; Blueprint Progress
                  </h3>
                  <span className="font-mono text-xs font-bold tabular-nums text-[#5B4CE0]">
                    {mirrorAstronaut.loggedInToday ? 'Checked In Today' : 'Pending Today'} ·{' '}
                    {doneHabits.length}/{BLUEPRINT_HABITS.length} ({checklistPct}%)
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono bg-[#F8F6FC] p-2 rounded border border-[#1E2433]/30">
                  <div>
                    Exercise:{' '}
                    <strong className="text-[#1E2433]">
                      {mirrorAstronaut.telemetry.exerciseMinutes !== null &&
                      mirrorAstronaut.telemetry.exerciseMinutes !== undefined
                        ? `${mirrorAstronaut.telemetry.exerciseMinutes} min`
                        : 'N/A'}
                    </strong>
                  </div>
                  <div>
                    Fluid Intake:{' '}
                    <strong className="text-[#1E2433]">
                      {mirrorAstronaut.telemetry.fluidIntakeL !== null &&
                      mirrorAstronaut.telemetry.fluidIntakeL !== undefined
                        ? `${mirrorAstronaut.telemetry.fluidIntakeL.toFixed(1)} L`
                        : 'N/A'}
                    </strong>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-[#047857]">
                    Completed Today ({doneHabits.length})
                  </div>
                  {doneHabits.length === 0 ? (
                    <p className="text-[11px] text-[#64748B]">No Blueprint goals completed yet.</p>
                  ) : (
                    doneHabits.map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center gap-2 text-xs font-medium text-[#1E2433] px-2.5 py-1.5 rounded bg-[#D1FAE5] border-[1.5px] border-[#1E2433]"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#047857] shrink-0" />
                        <span className="truncate">{h.title}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-[#B45309]">
                    Still Waiting ({pendingHabits.length})
                  </div>
                  {pendingHabits.length === 0 ? (
                    <p className="text-[11px] font-semibold text-[#047857]">
                      All daily Blueprint longevity protocols completed.
                    </p>
                  ) : (
                    pendingHabits.map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center gap-2 text-xs text-[#334155] px-2.5 py-1.5 rounded bg-white border-[1.5px] border-[#1E2433]"
                      >
                        <Clock className="w-3.5 h-3.5 text-[#D97706] shrink-0" />
                        <span className="truncate">{h.title}</span>
                      </div>
                    ))
                  )}
                </div>
              </section>

              {/* Ground Flight Surgeon Directive */}
              {canEdit && (
                <form
                  onSubmit={handleDirectiveSubmit}
                  className="pt-3 border-t-[1.5px] border-[#1E2433]/15 space-y-2"
                >
                  <h3
                    className="text-xs font-bold uppercase tracking-wider text-[#5B4CE0]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Send Earth Ground Directive
                  </h3>
                  <input
                    type="text"
                    value={directiveTitle}
                    onChange={(e) => setDirectiveTitle(e.target.value)}
                    maxLength={140}
                    placeholder="Directive title (e.g., Schedule Jugular Ultrasound)"
                    className="w-full rounded border-[1.5px] border-[#1E2433] bg-white px-2.5 py-1.5 text-xs text-[#1E2433] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#A78BFA]"
                  />
                  <textarea
                    value={directiveDetail}
                    onChange={(e) => setDirectiveDetail(e.target.value)}
                    rows={2}
                    maxLength={800}
                    placeholder="Flight surgeon countermeasure instructions..."
                    className="w-full rounded border-[1.5px] border-[#1E2433] bg-white px-2.5 py-1.5 text-xs text-[#1E2433] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#A78BFA]"
                  />
                  {directiveError && (
                    <p className="text-[11px] font-medium text-[#BE123C] break-all">
                      {directiveError}
                    </p>
                  )}
                  {directiveSuccess && (
                    <p className="text-[11px] font-semibold text-[#047857]">
                      {directiveSuccess}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={sendingDirective || !directiveTitle.trim() || !directiveDetail.trim()}
                    className="retro-btn w-full sm:w-auto min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-[#9AEAD4] text-[#1E2433] font-bold text-xs disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {sendingDirective ? 'Transmitting...' : 'Transmit to Crew'}
                  </button>
                </form>
              )}

              {/* Problems Happened & Solved (Report Log) */}
              <section className="space-y-2.5 pt-3 border-t-[1.5px] border-[#1E2433]/15">
                <div className="flex items-center justify-between text-xs">
                  <h3
                    className="font-bold uppercase tracking-wider text-[#1E2433]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Report Log &amp; Directives ({mirrorReports.length})
                  </h3>
                  <span className="font-mono text-[11px] font-semibold text-[#475569]">
                    {openProblems.length} Open · {solvedProblems.length} Solved
                  </span>
                </div>

                {mirrorReports.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No report events logged yet.</p>
                ) : (
                  <div className="space-y-2">
                    {mirrorReports.map((rep) => (
                      <div key={rep.id} className="retro-card p-2.5 space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span
                            className={
                              rep.category === 'command_directive'
                                ? 'text-[#5B4CE0] font-bold'
                                : rep.status === 'open'
                                  ? 'text-[#B45309] font-bold'
                                  : rep.status === 'resolved'
                                    ? 'text-[#047857] font-bold'
                                    : 'text-[#5B4CE0] font-bold'
                            }
                          >
                            {rep.category === 'command_directive'
                              ? '★ Earth Ground Directive'
                              : rep.status === 'open'
                                ? '▲ Active Issue'
                                : rep.status === 'resolved'
                                  ? '● Solved'
                                  : '● Log Entry'}
                          </span>
                          <span className="font-mono tabular-nums text-[#64748B]">
                            {new Date(rep.createdAtMs).toISOString().slice(11, 16)} UTC
                          </span>
                        </div>
                        <div className="text-xs font-bold text-[#1E2433]">{rep.title}</div>
                        <p className="text-[11px] text-[#334155]">{rep.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </aside>

          {/* Mobile Action & Zone Diagnostic Tab (< lg) */}
          {mobileMirrorTab === 'action' && (
            <div className="lg:hidden flex-1 min-h-0 overflow-hidden flex flex-col gap-2 p-0.5">
              <div className="flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileMirrorTab('mirror')}
                  className="retro-btn min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#FDEFB2] text-xs font-semibold text-[#1E2433]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to 3D Mirror
                </button>
                <span className="text-[11px] font-mono text-[#475569] truncate">
                  {mirrorAstronaut.astronautCode}
                </span>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 halo-scroll shrink-0">
                {(Object.keys(NASA_ZONE_PROTOCOLS) as AnatomicalZoneId[]).map((zId) => {
                  const sev = mirrorAstronaut.zoneStatuses[zId]?.severity ?? 'nominal';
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
                {selectedZoneId ? (
                  <BodyDiagnosticPanel
                    astronaut={mirrorAstronaut}
                    spacecraft={mirrorSpacecraft}
                    zoneId={selectedZoneId}
                    checklistCompletionPct={checklistPct}
                    canEdit={canEdit}
                    isMirrorView={true}
                    onClose={() => setSelectedZoneId(null)}
                    onReportSoreness={(z, lvl, note) =>
                      onReportSoreness(mirrorAstronaut, z, lvl, habits, note)
                    }
                    onResolveAnomaly={(z, note) =>
                      onResolveAnomaly(mirrorAstronaut, z, habits, note)
                    }
                  />
                ) : (
                  <section className="retro-card p-3.5 bg-[#FCFBFD] text-xs text-[#475569] space-y-2">
                    <div className="font-bold text-[#1E2433]">Select an Anatomical Region</div>
                    <p>
                      Choose any region above or tap an organ on the 3D Mirror to inspect telemetry, run Gemini NASA briefings, or resolve alerts.
                    </p>
                  </section>
                )}
              </div>
            </div>
          )}

          {/* Mobile Stats Tab (< lg) */}
          {mobileMirrorTab === 'stats' && (
            <div className="lg:hidden flex-1 min-h-0 overflow-y-auto halo-scroll space-y-2.5">
              <QuickStatsOverlay
                telemetry={mirrorAstronaut.telemetry}
                astronautName={mirrorAstronaut.name}
              />
              <section className="retro-card p-3.5 bg-[#FCFBFD] space-y-1.5 text-xs">
                <div className="font-bold text-[#1E2433]">
                  Mood: {mirrorAstronaut.mood} · Fatigue {mirrorAstronaut.fatigue}/10 · Stress {mirrorAstronaut.stress}/10
                </div>
                <div className={`font-semibold ${psychologicalReadout.tone}`}>
                  {psychologicalReadout.label}
                </div>
                <p className="text-[#334155] leading-relaxed">{psychologicalReadout.summary}</p>
              </section>
            </div>
          )}

          {/* Exact Mirror of Astronaut's 3D Hologram + Quick Stats + Diagnostics */}
          <main
            className={`retro-window flex-1 flex-col min-h-0 overflow-hidden ${
              mobileMirrorTab === 'mirror' ? 'flex' : 'hidden lg:flex'
            }`}
          >
            <div className="px-3.5 sm:px-4 py-2 bg-[#BAE6FD] border-b-2 border-[#1E2433] flex items-center justify-between shrink-0">
              <span
                className="text-xs font-bold tracking-wide text-[#1E2433] truncate"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Astronaut Hologram Mirror · {mirrorAstronaut.name} ({mirrorAstronaut.astronautCode})
              </span>
              <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
                <span className="w-2.5 h-2.5 border-[1.5px] border-[#1E2433] bg-[#FCFBFD]" />
                <span className="w-2.5 h-2.5 border-[1.5px] border-[#1E2433] bg-[#FDE68A]" />
              </div>
            </div>

            <div className="flex-1 relative min-h-0 bg-[#040711] overflow-hidden">
              <HologramBody3D
                zoneStatuses={mirrorAstronaut.zoneStatuses}
                selectedZoneId={selectedZoneId}
                onSelectZone={(z) => {
                  setSelectedZoneId(z);
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setMobileMirrorTab('action');
                  }
                }}
              />

              {/* Mobile bottom bar on 3D Mirror (< lg) */}
              <div className="lg:hidden absolute bottom-2.5 left-2.5 right-2.5 z-10 pointer-events-none">
                <div className="pointer-events-auto retro-card bg-[#FCFBFD] px-3 py-1.5 text-[11px] font-semibold text-[#1E2433] flex items-center justify-between gap-2">
                  {selectedZoneId ? (
                    <>
                      <span className="truncate">
                        Zone:{' '}
                        <strong className="text-[#5B4CE0]">
                          {NASA_ZONE_PROTOCOLS[selectedZoneId].label}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobileMirrorTab('action')}
                        className="retro-btn min-h-[34px] px-2.5 py-1 rounded bg-[#9AEAD4] text-[#1E2433] font-bold text-[11px] whitespace-nowrap shrink-0"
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

              <div className="hidden lg:block absolute bottom-4 left-4 z-10 w-[280px] xl:w-[340px] max-w-[calc(100%-2rem)]">
                <QuickStatsOverlay
                  telemetry={mirrorAstronaut.telemetry}
                  astronautName={mirrorAstronaut.name}
                />
              </div>

              {selectedZoneId && (
                <div className="hidden lg:flex absolute bottom-4 right-4 z-20 w-[300px] xl:w-[375px] max-h-[calc(100%-5rem)] flex-col">
                  <BodyDiagnosticPanel
                    astronaut={mirrorAstronaut}
                    spacecraft={mirrorSpacecraft}
                    zoneId={selectedZoneId}
                    checklistCompletionPct={checklistPct}
                    canEdit={canEdit}
                    isMirrorView={true}
                    onClose={() => setSelectedZoneId(null)}
                    onReportSoreness={(z, lvl, note) =>
                      onReportSoreness(mirrorAstronaut, z, lvl, habits, note)
                    }
                    onResolveAnomaly={(z, note) =>
                      onResolveAnomaly(mirrorAstronaut, z, habits, note)
                    }
                  />
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto halo-scroll halo-canvas-bg p-3 sm:p-5">
      <div className="max-w-[1400px] mx-auto space-y-3.5 sm:space-y-5">
        {/* Command Center Header & Fleet Summary Window */}
        <section className="retro-window overflow-hidden">
          <div className="px-4 py-2 bg-[#DDD6FE] border-b-2 border-[#1E2433] flex items-center justify-between">
            <span
              className="text-xs font-bold tracking-wide text-[#1E2433]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Earth Command Center · Fleet Overview (GET /api/fleet)
            </span>
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="w-2.5 h-2.5 border-[1.5px] border-[#1E2433] bg-[#FCFBFD]" />
              <span className="w-2.5 h-2.5 border-[1.5px] border-[#1E2433] bg-[#9AEAD4]" />
            </div>
          </div>

          <div className="p-3.5 sm:p-5 bg-[#FCFBFD] flex flex-col md:flex-row md:items-end justify-between gap-3.5 sm:gap-4">
            <div>
              <h1
                className="text-lg sm:text-2xl font-bold text-[#1E2433] tracking-tight"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Fleet Health Operations
              </h1>
              <p className="text-xs sm:text-sm text-[#475569] mt-1">
                Live 5-second telemetry across {spacecrafts.length} active spacecraft ({astronauts.length} crew members). Select any spacecraft to drill down into its roster or open a read-only 3D astronaut mirror.
              </p>
            </div>

            <div className="grid grid-cols-4 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-6 text-xs font-mono tabular-nums">
              <div>
                <span className="text-[#64748B] block font-sans text-[10px] sm:text-xs font-semibold">
                  CHECKED IN
                </span>
                <span className="text-base sm:text-lg font-bold text-[#047857]">
                  {totalLoggedIn} / {filteredAstronauts.length}
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block font-sans text-[10px] sm:text-xs font-semibold">
                  AVG SCORE
                </span>
                <span className="text-base sm:text-lg font-bold text-[#5B4CE0]">
                  {fleetAvgScore}%
                </span>
              </div>
              <div>
                <span className="text-[#64748B] block font-sans text-[10px] sm:text-xs font-semibold">
                  CAUTION CREW
                </span>
                <span className="text-base sm:text-lg font-bold text-[#B45309]">{totalCaution}</span>
              </div>
              <div>
                <span className="text-[#64748B] block font-sans text-[10px] sm:text-xs font-semibold">
                  CRITICAL CREW
                </span>
                <span className="text-base sm:text-lg font-bold text-[#BE123C]">{totalCritical}</span>
              </div>
            </div>
          </div>

          {/* Demo Reset & Simulation Strip */}
          {onTriggerScenario && astronauts.length > 0 && (
            <div className="px-3.5 sm:px-5 py-2.5 bg-[#F8F6FC] border-t-[1.5px] border-[#1E2433]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-[#334155]">
                <Zap className="w-3.5 h-3.5 text-[#5B4CE0]" />
                <span>Demo Telemetry Controls:</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={simBusy}
                  onClick={() => void handleCommandScenario(astronauts[0], 'restore_nominal')}
                  className="retro-btn inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#9AEAD4] text-[#1E2433] font-bold text-xs disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Restore Nominal (Reset Demo DB)
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Fleet Dashboard Cards from GET /api/fleet (2 Real Spacecraft) */}
        <section
          aria-label="Spacecraft Fleet Dashboard"
          className="grid grid-cols-1 lg:grid-cols-2 gap-4"
        >
          {spacecrafts.map((sc) => {
            const scAstronauts = astronauts.filter((a) => a.spacecraftId === sc.id);
            const crewCount = sc.activeCrewCount ?? scAstronauts.length;
            const loggedIn =
              sc.loggedInToday !== undefined
                ? sc.loggedInToday
                : scAstronauts.filter((a) => a.loggedInToday).length;
            const avgScore =
              sc.averageScore !== undefined
                ? sc.averageScore
                : scAstronauts.length > 0
                  ? Math.round(
                      (scAstronauts.reduce((s, a) => s + a.healthScore, 0) /
                        scAstronauts.length) *
                        10
                    ) / 10
                  : 0;
            const alerts = sc.activeAlertCounts ?? { yellow: 0, red: 0, total: 0 };
            const scConditions = sc.spacecraftConditions ?? [];
            const isSelected = selectedSpacecraftId === sc.id;

            return (
              <div
                key={sc.id}
                className={`retro-window overflow-hidden transition-all ${
                  isSelected ? 'ring-2 ring-[#5B4CE0]' : ''
                }`}
              >
                <div
                  className={`px-4 py-2 border-b-2 border-[#1E2433] flex items-center justify-between gap-2 text-xs ${
                    scConditions.length > 0 ? 'bg-[#FDE68A]' : 'bg-[#BAE6FD]'
                  }`}
                >
                  <span className="font-mono font-bold text-[#1E2433]">
                    Spacecraft #{sc.id} ({sc.missionCode}) · {sc.name}
                  </span>
                  <span className="font-mono font-semibold text-[#1E2433]">
                    Start: {sc.missionStartDate ?? 'N/A'}
                  </span>
                </div>

                <div className="p-4 bg-[#FCFBFD] space-y-3">
                  {/* Metrics Row: Crew Count, Logged In Today, Average Score, Active Alerts by Color */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                    <div className="p-2 rounded bg-[#F8F6FC] border border-[#1E2433]/25">
                      <span className="block text-[10px] font-sans font-bold text-[#64748B]">
                        CREW COUNT
                      </span>
                      <span className="text-sm font-bold text-[#1E2433]">{crewCount} Crew</span>
                    </div>
                    <div className="p-2 rounded bg-[#F8F6FC] border border-[#1E2433]/25">
                      <span className="block text-[10px] font-sans font-bold text-[#64748B]">
                        LOGGED IN TODAY
                      </span>
                      <span className="text-sm font-bold text-[#047857]">
                        {loggedIn} / {crewCount}
                      </span>
                    </div>
                    <div className="p-2 rounded bg-[#F8F6FC] border border-[#1E2433]/25">
                      <span className="block text-[10px] font-sans font-bold text-[#64748B]">
                        AVERAGE SCORE
                      </span>
                      <span className="text-sm font-bold text-[#5B4CE0]">{avgScore}%</span>
                    </div>
                    <div className="p-2 rounded bg-[#F8F6FC] border border-[#1E2433]/25">
                      <span className="block text-[10px] font-sans font-bold text-[#64748B]">
                        ALERTS BY COLOR
                      </span>
                      <span className="text-xs font-bold">
                        <span className="text-[#BE123C]">Red:{alerts.red}</span> ·{' '}
                        <span className="text-[#B45309]">Yel:{alerts.yellow}</span>
                      </span>
                    </div>
                  </div>

                  {/* Honest Spacecraft Metadata (N/A when backend does not have it) */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#475569] font-mono">
                    <span>Mission Start: {sc.missionStartDate ?? 'N/A'}</span>
                    <span>·</span>
                    <span>Orbit: {sc.orbitType || 'N/A'}</span>
                    <span>·</span>
                    <span>Shielding: {sc.shieldRating || 'N/A'}</span>
                  </div>

                  {/* Spacecraft-Level Conditions (e.g., Cabin CO2 on Spacecraft 2) */}
                  <div className="pt-2 border-t border-[#1E2433]/15 space-y-1.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#1E2433]">
                      Spacecraft-Wide Conditions ({scConditions.length})
                    </div>
                    {scConditions.length === 0 ? (
                      <div className="text-xs font-semibold text-[#047857]">
                        ● Nominal Habitat Environment — No spacecraft-level condition alerts.
                      </div>
                    ) : (
                      scConditions.map((cond) => {
                        const isUnsourced = cond.evidenceLevel === 'unsourced_pasted_document';
                        return (
                          <div
                            key={cond.conditionId}
                            className="p-2.5 rounded bg-[#FFFBEB] border-[1.5px] border-[#1E2433] space-y-1 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1">
                              <span className="font-bold text-[#92400E]">
                                ▲ {cond.name} ({cond.conditionId})
                              </span>
                              <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-white border border-[#1E2433]">
                                stage: {cond.stage}
                              </span>
                            </div>
                            <div className="text-[10px] font-semibold text-[#B45309]">
                              {isUnsourced
                                ? 'Protocol reference, pending verification (unsourced_pasted_document)'
                                : 'NASA Hazard Reference'}
                            </div>
                            {Array.isArray(cond.guidanceSteps) && cond.guidanceSteps.length > 0 && (
                              <p className="text-[11px] text-[#334155]">
                                {cond.guidanceSteps[0]}
                              </p>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Drill-Down Button */}
                  <div className="pt-1 flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedSpacecraftId(isSelected ? 'all' : sc.id)
                      }
                      className={`retro-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-bold ${
                        isSelected
                          ? 'bg-[#9AEAD4] text-[#1E2433]'
                          : 'bg-[#DDD6FE] text-[#1E2433]'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      {isSelected
                        ? 'Showing Crew Roster (Click to Show All)'
                        : `Drill Down Crew Roster (${crewCount})`}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        {/* Spacecraft Selector Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:overflow-visible sm:pb-0 sm:flex-wrap">
          <button
            type="button"
            onClick={() => setSelectedSpacecraftId('all')}
            className={`retro-btn inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap ${
              selectedSpacecraftId === 'all'
                ? 'bg-[#9AEAD4] text-[#1E2433]'
                : 'bg-[#FCFBFD] text-[#334155]'
            }`}
          >
            <Rocket className="w-3.5 h-3.5" />
            All Spacecraft ({astronauts.length})
          </button>

          {spacecrafts.map((sc) => {
            const count = astronauts.filter((a) => a.spacecraftId === sc.id).length;
            const logged = astronauts.filter(
              (a) => a.spacecraftId === sc.id && a.loggedInToday
            ).length;
            return (
              <button
                key={sc.id}
                type="button"
                onClick={() => setSelectedSpacecraftId(sc.id)}
                className={`retro-btn inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold whitespace-nowrap ${
                  selectedSpacecraftId === sc.id
                    ? 'bg-[#BAE6FD] text-[#1E2433]'
                    : 'bg-[#FCFBFD] text-[#334155]'
                }`}
              >
                <span>{sc.name}</span>
                <span className="font-mono text-[11px] text-[#475569]">
                  {logged}/{count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Spacecraft Drill-Down Roster when a specific spacecraft is selected */}
        {selectedSpacecraftId !== 'all' &&
          (() => {
            const sc = getSpacecraft(selectedSpacecraftId);
            if (!sc) return null;
            const rosterItems =
              spacecraftDetail && String(spacecraftDetail.id) === sc.id
                ? spacecraftDetail.crewRoster
                : filteredAstronauts.map((a) => ({
                    id: Number(a.id),
                    name: a.name,
                    ringId: a.astronautCode,
                    spacecraftId: Number(sc.id),
                    loggedInToday: a.loggedInToday,
                    score: a.healthScore,
                    worstBodyPartStatus: Object.values(a.zoneStatuses).some(
                      (z) => z.severity === 'critical'
                    )
                      ? ('red' as const)
                      : Object.values(a.zoneStatuses).some((z) => z.severity === 'caution')
                        ? ('yellow' as const)
                        : ('green' as const),
                  }));

            return (
              <section className="retro-window overflow-hidden">
                <div className="px-4 py-2 bg-[#EDE7F6] border-b-2 border-[#1E2433] flex flex-wrap items-center justify-between gap-2 text-xs text-[#1E2433]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold">
                      Spacecraft Drill-Down · {sc.name} (ID #{sc.id})
                    </span>
                    <span className="text-[#94A3B8]">·</span>
                    <span className="font-mono font-semibold text-[#5B4CE0]">
                      Mission Start: {sc.missionStartDate ?? 'N/A'}
                    </span>
                    <span className="text-[#94A3B8]">·</span>
                    <span>Orbit: {sc.orbitType}</span>
                    <span className="text-[#94A3B8]">·</span>
                    <span>Shielding: {sc.shieldRating}</span>
                  </div>
                  <span className="font-mono text-[11px] font-bold text-[#5B4CE0]">
                    GET /api/spacecraft/{sc.id}
                  </span>
                </div>

                <div className="p-3.5 bg-[#FCFBFD] overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b-[1.5px] border-[#1E2433] text-[11px] font-mono uppercase text-[#64748B]">
                        <th className="py-1.5 px-2">ID</th>
                        <th className="py-1.5 px-2">Crew Member</th>
                        <th className="py-1.5 px-2">Ring ID</th>
                        <th className="py-1.5 px-2">Logged In Today</th>
                        <th className="py-1.5 px-2">Health Score</th>
                        <th className="py-1.5 px-2">Worst Body Part</th>
                        <th className="py-1.5 px-2 text-right">Mirror</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1E2433]/15">
                      {rosterItems.map((member) => (
                        <tr key={member.id} className="hover:bg-[#F8F6FC]">
                          <td className="py-2 px-2 font-mono font-bold text-[#1E2433]">
                            #{member.id}
                          </td>
                          <td className="py-2 px-2 font-bold text-[#1E2433]">{member.name}</td>
                          <td className="py-2 px-2 font-mono text-[#475569]">{member.ringId}</td>
                          <td className="py-2 px-2">
                            <span
                              className={
                                member.loggedInToday
                                  ? 'text-[#047857] font-semibold'
                                  : 'text-[#B45309] font-semibold'
                              }
                            >
                              {member.loggedInToday ? '● Yes' : '○ No'}
                            </span>
                          </td>
                          <td className="py-2 px-2 font-mono font-bold text-[#5B4CE0]">
                            {member.score}%
                          </td>
                          <td className="py-2 px-2">
                            <span
                              className={`px-2 py-0.5 rounded border border-[#1E2433] font-mono text-[11px] font-bold ${
                                member.worstBodyPartStatus === 'red'
                                  ? 'bg-[#FECDD3] text-[#9F1239]'
                                  : member.worstBodyPartStatus === 'yellow'
                                    ? 'bg-[#FDE68A] text-[#92400E]'
                                    : 'bg-[#D1FAE5] text-[#065F46]'
                              }`}
                            >
                              {member.worstBodyPartStatus}
                            </span>
                          </td>
                          <td className="py-2 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => setMirrorAstronautId(String(member.id))}
                              className="retro-btn px-2.5 py-1 rounded bg-[#DDD6FE] text-[11px] font-bold text-[#1E2433]"
                            >
                              Mirror →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })()}

        {/* Crew Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredAstronauts.map((ast) => {
            const sc = getSpacecraft(ast.spacecraftId);
            const flaggedZones = (Object.keys(ast.zoneStatuses) as AnatomicalZoneId[]).filter(
              (z) => ast.zoneStatuses[z]?.severity !== 'nominal'
            );
            const hasCritical = flaggedZones.some(
              (z) => ast.zoneStatuses[z].severity === 'critical'
            );
            const headerTint = hasCritical
              ? 'bg-[#FECDD3]'
              : flaggedZones.length > 0
                ? 'bg-[#FDE68A]'
                : 'bg-[#BFF3E0]';

            return (
              <article
                key={ast.id}
                className="retro-window overflow-hidden flex flex-col justify-between"
              >
                <div>
                  {/* Retro Card Title Strip */}
                  <div
                    className={`px-4 py-2 border-b-2 border-[#1E2433] flex items-center justify-between gap-2 text-[11px] ${headerTint}`}
                  >
                    <span className="font-mono font-bold text-[#1E2433]">
                      ID #{ast.id} · {ast.astronautCode} · {sc?.name ?? ast.spacecraftId}
                    </span>
                    <span className="font-semibold text-[#1E2433]">
                      {hasCritical
                        ? '✖ Critical'
                        : flaggedZones.length > 0
                          ? '▲ Caution'
                          : '● Nominal'}
                    </span>
                  </div>

                  <div className="p-4 space-y-3 bg-[#FCFBFD]">
                    {/* Top Card Row */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3
                          className="text-base font-bold text-[#1E2433] truncate"
                          style={{ fontFamily: 'var(--font-display)' }}
                        >
                          {ast.name}
                        </h3>
                        <p className="text-xs text-[#475569] truncate">{ast.role}</p>
                      </div>
                      <CircularHealthRing score={ast.healthScore} size={46} />
                    </div>

                    {/* Login & Mood Metadata */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={
                          ast.loggedInToday
                            ? 'text-[#047857] font-semibold'
                            : 'text-[#B45309] font-semibold'
                        }
                      >
                        {ast.loggedInToday ? '● Checked In Today' : '○ Pending Check-In'}
                      </span>
                      <span className="text-[#94A3B8]">·</span>
                      <span className="text-[#334155] font-medium">Mood: {ast.mood}</span>
                    </div>

                    {/* Honest Quick Telemetry Metrics */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:gap-2 pt-2.5 border-t-[1.5px] border-[#1E2433]/15 text-xs font-mono tabular-nums">
                      <div className="flex items-center justify-between sm:block">
                        <span className="text-[10px] font-sans font-bold text-[#64748B] sm:block">
                          RESTING HR / HRV
                        </span>
                        <span className="text-[#1E2433] font-semibold">
                          {ast.telemetry.heartRateBpm} bpm · {ast.telemetry.hrvMs}ms
                        </span>
                      </div>
                      <div className="flex items-center justify-between sm:block">
                        <span className="text-[10px] font-sans font-bold text-[#64748B] sm:block">
                          SLEEP EFFICIENCY
                        </span>
                        <span className="text-[#1E2433] font-semibold">
                          {ast.telemetry.sleepScore}% ({ast.telemetry.deepRemHours}h D+R)
                        </span>
                      </div>
                      <div className="flex items-center justify-between sm:block">
                        <span className="text-[10px] font-sans font-bold text-[#64748B] sm:block">
                          RADIATION
                        </span>
                        <span
                          className={
                            ast.telemetry.radiationDailyMsv >= 2.0
                              ? 'text-[#BE123C] font-bold'
                              : 'text-[#1E2433] font-semibold'
                          }
                        >
                          {ast.telemetry.radiationDailyMsv.toFixed(2)} mSv/d
                        </span>
                      </div>
                    </div>

                    {/* Mood / Stress / Active Body Flags */}
                    <div className="pt-2.5 border-t-[1.5px] border-[#1E2433]/15 text-xs space-y-1.5">
                      <div className="flex items-center justify-between text-[#475569] font-mono tabular-nums text-[11px] font-medium">
                        <span>Fatigue: {ast.fatigue}/10</span>
                        <span>Stress: {ast.stress}/10</span>
                        <span>Exercise Goal: {ast.telemetry.aredLoadPct}%</span>
                      </div>

                      {flaggedZones.length > 0 ? (
                        <div className="flex items-start gap-1.5 text-[11px] font-semibold text-[#B45309] pt-1">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#D97706]" />
                          <span>
                            Flagged:{' '}
                            {flaggedZones
                              .map((z) => NASA_ZONE_PROTOCOLS[z].label)
                              .join(', ')}
                          </span>
                        </div>
                      ) : (
                        <div className="text-[11px] font-semibold text-[#047857] pt-1">
                          ● All 7 anatomical regions nominal
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="px-4 pb-4 bg-[#FCFBFD]">
                  <button
                    type="button"
                    onClick={() => setMirrorAstronautId(ast.id)}
                    className="retro-btn w-full min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 py-2 px-3 rounded-md bg-[#DDD6FE] text-xs font-bold text-[#1E2433] hover:bg-[#D0C6FC]"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Open Live 3D Mirror &amp; Report
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
};
