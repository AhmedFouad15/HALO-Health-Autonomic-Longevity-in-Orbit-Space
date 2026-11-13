import React from 'react';
import { Activity, Moon, Radiation } from 'lucide-react';
import { AstronautTelemetry } from '../types/halo';

interface QuickStatsOverlayProps {
  telemetry: AstronautTelemetry;
  astronautName: string;
}

export const QuickStatsOverlay: React.FC<QuickStatsOverlayProps> = ({
  telemetry,
  astronautName,
}) => {
  const radStatus =
    telemetry.radiationDailyMsv >= 2.0
      ? { label: '✖ High Flux', tone: 'text-[#BE123C]' }
      : telemetry.radiationDailyMsv >= 1.2
        ? { label: '▲ Elevated', tone: 'text-[#B45309]' }
        : { label: '● Nominal', tone: 'text-[#047857]' };

  const sleepStatus =
    telemetry.sleepScore >= 82
      ? { label: '● Optimal', tone: 'text-[#047857]' }
      : telemetry.sleepScore >= 70
        ? { label: '▲ Fair', tone: 'text-[#B45309]' }
        : { label: '✖ Deficit', tone: 'text-[#BE123C]' };

  return (
    <section
      aria-label="Quick Biometric Stats"
      className="retro-window w-full overflow-hidden text-[#1E2433]"
    >
      <div className="flex items-center justify-between gap-2 px-3.5 py-2 bg-[#BFF3E0] border-b-2 border-[#1E2433]">
        <span
          className="text-xs font-bold tracking-wide text-[#1E2433] truncate"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          Quick Stats
        </span>
        <span className="text-[11px] font-medium text-[#334155] truncate">{astronautName}</span>
      </div>

      <div className="p-3.5 bg-[#FCFBFD]">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
          {/* Heart */}
          <div className="flex items-center justify-between sm:block sm:space-y-1 pb-2 sm:pb-0 border-b sm:border-b-0 border-[#1E2433]/10">
            <div className="space-y-0.5 sm:space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                <Activity className="w-3.5 h-3.5 text-[#5B4CE0] shrink-0" />
                <span>Heart</span>
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-[#1E2433] leading-tight">
                {telemetry.heartRateBpm}
                <span className="text-[11px] font-normal text-[#64748B] ml-1">bpm</span>
              </div>
            </div>
            <div className="text-right sm:text-left sm:space-y-1">
              <div className="font-mono tabular-nums text-[11px] text-[#475569]">
                HRV {telemetry.hrvMs} ms
              </div>
              <div className="font-mono tabular-nums text-[11px] text-[#64748B]">
                RHR {telemetry.restingHrBpm} bpm
              </div>
            </div>
          </div>

          {/* Sleep */}
          <div className="flex items-center justify-between sm:block sm:space-y-1 pb-2 sm:pb-0 border-b sm:border-b-0 border-[#1E2433]/10">
            <div className="space-y-0.5 sm:space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                <Moon className="w-3.5 h-3.5 text-[#5B4CE0] shrink-0" />
                <span>Sleep</span>
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-[#1E2433] leading-tight">
                {telemetry.sleepScore}
                <span className="text-[11px] font-normal text-[#64748B] ml-1">/100</span>
              </div>
            </div>
            <div className="text-right sm:text-left sm:space-y-1">
              <div className="font-mono tabular-nums text-[11px] text-[#475569]">
                {telemetry.deepRemHours}h Deep+REM
              </div>
              <div className={`text-[11px] font-semibold ${sleepStatus.tone}`}>
                {sleepStatus.label}
              </div>
            </div>
          </div>

          {/* Radiation */}
          <div className="flex items-center justify-between sm:block sm:space-y-1">
            <div className="space-y-0.5 sm:space-y-1">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569]">
                <Radiation className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                <span>Radiation</span>
              </div>
              <div className="font-mono tabular-nums text-lg font-bold text-[#1E2433] leading-tight">
                {telemetry.radiationDailyMsv.toFixed(2)}
                <span className="text-[11px] font-normal text-[#64748B] ml-1">mSv/d</span>
              </div>
            </div>
            <div className="text-right sm:text-left sm:space-y-1">
              <div className="font-mono tabular-nums text-[11px] text-[#475569]">
                Total {telemetry.radiationCumulativeMsv.toFixed(1)} mSv
              </div>
              <div className={`text-[11px] font-semibold ${radStatus.tone}`}>
                {radStatus.label}
              </div>
            </div>
          </div>
        </div>

        <div className="mt-3 pt-2.5 border-t-[1.5px] border-[#1E2433]/15 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] font-mono tabular-nums text-[#475569]">
          <span>O2 {telemetry.cabinO2Pct}%</span>
          <span className="text-[#94A3B8]" aria-hidden="true">·</span>
          <span>CO2 {telemetry.cabinCo2MmHg} mmHg</span>
          <span className="text-[#94A3B8]" aria-hidden="true">·</span>
          <span>
            Temp {telemetry.skinTempDeltaC >= 0 ? '+' : ''}
            {telemetry.skinTempDeltaC.toFixed(1)}°C
          </span>
        </div>
      </div>
    </section>
  );
};
