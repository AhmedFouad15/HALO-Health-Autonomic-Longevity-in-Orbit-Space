import React, { useEffect, useState } from 'react';
import { AlertOctagon, LogOut } from 'lucide-react';
import {
  AstronautRecord,
  BackendConnectionState,
  SpacecraftRecord,
  WorkspaceView,
} from '../types/halo';
import { evaluateMissedDays, getOnTimeRewardForSteps } from '../utils/vitalsStreak';

interface TopTelemetryBarProps {
  activeView: WorkspaceView;
  onChangeView: (view: WorkspaceView) => void;
  activeAstronaut: AstronautRecord | null;
  activeSpacecraft: SpacecraftRecord | null;
  userEmail: string | null;
  isAdmin: boolean;
  onSignOut: () => void;
  backendConnection?: BackendConnectionState;
}

export const TopTelemetryBar: React.FC<TopTelemetryBarProps> = ({
  activeView,
  onChangeView,
  activeAstronaut,
  activeSpacecraft,
  userEmail,
  isAdmin,
  onSignOut,
  backendConnection,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const utcDate = now.toISOString().slice(0, 10);
  const utcTime = now.toISOString().slice(11, 19);

  // Mission Elapsed Time anchor from activeSpacecraft.missionStartDate or fallback 2026-06-24T00:00:00Z
  const startIso = activeSpacecraft?.missionStartDate
    ? `${activeSpacecraft.missionStartDate}T00:00:00Z`
    : '2026-06-24T08:00:00Z';
  const parsedStartMs = Date.parse(startIso);
  const missionStartMs = Number.isNaN(parsedStartMs) ? Date.UTC(2026, 5, 24, 8, 0, 0) : parsedStartMs;
  const elapsedSec = Math.max(0, Math.floor((now.getTime() - missionStartMs) / 1000));
  const metDays =
    typeof activeAstronaut?.missionDay === 'number'
      ? Math.max(0, activeAstronaut.missionDay - 1)
      : Math.floor(elapsedSec / 86400);
  const metHours = String(Math.floor((elapsedSec % 86400) / 3600)).padStart(2, '0');
  const metMins = String(Math.floor((elapsedSec % 3600) / 60)).padStart(2, '0');
  const metSecs = String(elapsedSec % 60).padStart(2, '0');

  const healthScore = activeAstronaut?.healthScore ?? 0;
  const barColor =
    healthScore >= 80
      ? 'bg-[#34D399]'
      : healthScore >= 65
        ? 'bg-[#FBBF24]'
        : 'bg-[#FB7185]';

  const healthStateLabel =
    healthScore >= 80 ? '● Nominal' : healthScore >= 65 ? '▲ Caution' : '✖ Critical';
  const healthTextTone =
    healthScore >= 80
      ? 'text-[#047857]'
      : healthScore >= 65
        ? 'text-[#B45309]'
        : 'text-[#BE123C]';

  const vitalsPreview = activeAstronaut
    ? evaluateMissedDays(activeAstronaut.vitalsTracking, now).tracking
    : null;
  const nextOnTimePts = vitalsPreview
    ? getOnTimeRewardForSteps(vitalsPreview.bonusSteps)
    : 20;

  const hasPenalty =
    typeof activeAstronaut?.diagnosisPenalty === 'number' &&
    activeAstronaut.diagnosisPenalty > 0;
  const capApplied = activeAstronaut?.capApplied ?? null;

  return (
    <div className="shrink-0 border-b-2 border-[#1E2433] bg-[#FCFBFD]">
      {/* Backend Unreachable Banner */}
      {backendConnection?.status === 'unreachable' && (
        <div
          role="alert"
          className="px-3.5 py-1.5 bg-[#FECDD3] border-b-2 border-[#1E2433] flex items-center justify-between gap-2 text-xs font-bold text-[#9F1239]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertOctagon className="w-4 h-4 shrink-0 text-[#BE123C]" />
            <span className="truncate">
              BACKEND UNREACHABLE — {backendConnection.message || 'Cannot connect to SQLite API'}
            </span>
          </div>
          <span className="font-mono text-[11px] shrink-0">Retrying every 5s...</span>
        </div>
      )}

      {/* Top Bar: 3 clean zones */}
      <header className="flex items-center justify-between gap-2 sm:gap-6 md:gap-8 px-3 sm:px-5 py-2 sm:py-2.5 border-b-[1.5px] border-[#1E2433]">
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <div className="h-7 w-7 sm:h-8 sm:w-8 rounded-md overflow-hidden border-[1.5px] border-[#1E2433] bg-[#1E2433] shrink-0">
            <img
              src="/assets/aistudio/logo_halo_05d85299.jpeg"
              alt="HALO Space Mission Logo"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </div>
          <span
            className="text-base sm:text-lg font-bold tracking-wide text-[#1E2433] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            HALO
          </span>
        </div>

        <nav className="flex items-center gap-1.5 sm:gap-4 min-w-0" aria-label="Primary Workspace">
          <button
            type="button"
            onClick={() => onChangeView('astronaut')}
            className={`min-h-[38px] sm:min-h-0 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md border-[1.5px] ${
              activeView === 'astronaut'
                ? 'bg-[#9AEAD4] text-[#1E2433] border-[#1E2433] shadow-[2px_2px_0px_#1E2433]'
                : 'text-[#475569] border-transparent hover:text-[#1E2433]'
            }`}
          >
            <span className="sm:hidden">Astronaut</span>
            <span className="hidden sm:inline">Astronaut View</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onChangeView('command')}
              className={`min-h-[38px] sm:min-h-0 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md border-[1.5px] ${
                activeView === 'command'
                  ? 'bg-[#DDD6FE] text-[#1E2433] border-[#1E2433] shadow-[2px_2px_0px_#1E2433]'
                  : 'text-[#475569] border-transparent hover:text-[#1E2433]'
              }`}
            >
              <span className="sm:hidden">Command</span>
              <span className="hidden sm:inline">Earth Command Center</span>
            </button>
          )}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {userEmail && (
            <span className="hidden lg:inline text-xs text-[#475569] truncate max-w-[300px]">
              <span className={isAdmin ? 'text-[#5B4CE0] font-semibold' : 'text-[#0D9488] font-semibold'}>
                {isAdmin ? 'Admin' : 'Astronaut'}
              </span>
              <span className="text-[#94A3B8] mx-1.5" aria-hidden="true">
                ·
              </span>
              {userEmail}
            </span>
          )}
          <button
            type="button"
            onClick={onSignOut}
            aria-label="Sign Out"
            className="retro-btn min-h-[38px] sm:min-h-0 inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[#1E2433] bg-[#FDEFB2] rounded-md whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5 text-[#1E2433]" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      {/* Composite Health Progress Bar & Streak/Points (Left) + Mission Date/Time (Right) */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-1 sm:gap-3 px-3 sm:px-5 py-1.5 sm:py-2 bg-[#EDE7F6] text-[11px] sm:text-xs">
        {activeAstronaut && vitalsPreview ? (
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-1 sm:gap-2.5 min-w-0">
            <div className="flex items-center justify-between sm:justify-start gap-2 min-w-0 flex-wrap">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                <span className="text-[#1E2433] font-bold truncate max-w-[140px] sm:max-w-none">
                  {activeAstronaut.name}
                </span>
                <span className={`font-semibold whitespace-nowrap ${healthTextTone}`}>
                  {healthStateLabel}
                </span>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                <div
                  className="w-16 sm:w-28 h-2 sm:h-2.5 rounded-full bg-white border-[1.5px] border-[#1E2433] overflow-hidden shrink-0"
                  role="progressbar"
                  aria-valuenow={healthScore}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Astronaut Overall Health Score"
                >
                  <div
                    className={`h-full transition-all duration-300 ${barColor}`}
                    style={{ width: `${healthScore}%` }}
                  />
                </div>
                <span className="font-mono font-bold tabular-nums text-[#1E2433] text-right shrink-0">
                  {healthScore}%
                </span>
              </div>

              {(hasPenalty || capApplied) && (
                <div className="flex items-center gap-1.5 text-[10px] font-mono">
                  {hasPenalty && (
                    <span
                      title="Diagnosis Engine Penalty"
                      className="px-1.5 py-0.5 rounded bg-[#FDE68A] border border-[#1E2433] text-[#92400E] font-bold whitespace-nowrap"
                    >
                      Diag -{activeAstronaut.diagnosisPenalty}
                    </span>
                  )}
                  {capApplied && (
                    <span
                      title={capApplied}
                      className="px-1.5 py-0.5 rounded bg-[#FECDD3] border border-[#1E2433] text-[#9F1239] font-bold truncate max-w-[210px]"
                    >
                      {capApplied.split(' (')[0]}
                    </span>
                  )}
                </div>
              )}
            </div>

            <span className="text-[#94A3B8] hidden md:inline" aria-hidden="true">
              |
            </span>
            <div
              className="flex items-center justify-between sm:justify-start gap-2 font-mono tabular-nums whitespace-nowrap shrink-0 text-[10px] sm:text-xs"
              aria-label="Daily Vitals Streak and Points"
            >
              <div className="flex items-center gap-1.5 sm:gap-2">
                <span className="text-[#475569]">
                  Streak{' '}
                  <span className="font-bold text-[#5B4CE0]">{vitalsPreview.streak}d</span>
                </span>
                <span className="text-[#94A3B8]" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#475569]">
                  <span className="hidden sm:inline">Score </span>
                  <span className="font-bold text-[#1E2433]">{vitalsPreview.points} pts</span>
                </span>
                <span className="text-[#94A3B8]" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#475569]">
                  Next{' '}
                  <span className="font-bold text-[#047857]">+{nextOnTimePts}</span>
                </span>
              </div>
              {activeSpacecraft && (
                <span className="sm:hidden font-semibold text-[#5B4CE0] truncate">
                  {activeSpacecraft.missionCode} · {utcTime.slice(0, 5)} UTC
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="font-semibold text-[#475569]">
            Fleet Biometric Telemetry Active
          </div>
        )}

        <div className="hidden sm:flex flex-wrap items-center gap-3 text-[#1E2433] font-mono tabular-nums sm:ml-auto">
          {activeSpacecraft && (
            <>
              <span className="font-sans font-semibold text-[#1E2433]">
                {activeSpacecraft.name} ({activeSpacecraft.missionCode})
              </span>
              <span className="text-[#94A3B8]" aria-hidden="true">
                ·
              </span>
            </>
          )}
          <span>
            <span className="text-[#64748B]">UTC </span>
            {utcDate} {utcTime}
          </span>
          <span className="text-[#94A3B8]" aria-hidden="true">
            /
          </span>
          <span>
            <span className="text-[#64748B]">
              Mission Day {activeAstronaut?.missionDay ?? metDays + 1} ·{' '}
            </span>
            {activeAstronaut?.elapsedTime ?? `T+${metDays}d ${metHours}:${metMins}:${metSecs}`}
          </span>
        </div>
      </div>
    </div>
  );
};
