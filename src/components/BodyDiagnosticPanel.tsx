import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles, X } from 'lucide-react';
import { NASA_ZONE_PROTOCOLS } from '../data/nasaProtocols';
import {
  AnatomicalZoneId,
  AstronautRecord,
  GeminiGuidanceResult,
  SpacecraftRecord,
} from '../types/halo';

interface BodyDiagnosticPanelProps {
  astronaut: AstronautRecord;
  spacecraft: SpacecraftRecord | null;
  zoneId: AnatomicalZoneId;
  checklistCompletionPct: number;
  canEdit: boolean;
  onClose: () => void;
  onReportSoreness: (
    zoneId: AnatomicalZoneId,
    level: 'caution' | 'critical',
    note: string
  ) => Promise<void>;
  onResolveAnomaly: (zoneId: AnatomicalZoneId, note: string) => Promise<void>;
}

export const BodyDiagnosticPanel: React.FC<BodyDiagnosticPanelProps> = ({
  astronaut,
  spacecraft,
  zoneId,
  checklistCompletionPct,
  canEdit,
  onClose,
  onReportSoreness,
  onResolveAnomaly,
}) => {
  const protocol = NASA_ZONE_PROTOCOLS[zoneId];
  const zoneStatus = astronaut.zoneStatuses[zoneId] ?? {
    severity: 'nominal',
    reason: protocol.healthyGuidance,
  };

  const [showSorenessForm, setShowSorenessForm] = useState(false);
  const [sorenessSeverity, setSorenessSeverity] = useState<'caution' | 'critical'>('caution');
  const [sorenessNote, setSorenessNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<GeminiGuidanceResult | null>(null);

  useEffect(() => {
    setShowSorenessForm(false);
    setSorenessNote('');
    setAiResult(null);
    setAiError(null);
  }, [zoneId, astronaut.id]);

  const statusMeta =
    zoneStatus.severity === 'critical'
      ? { label: '✖ Critical', tone: 'text-[#BE123C]', headerBg: 'bg-[#FECDD3]' }
      : zoneStatus.severity === 'caution'
        ? { label: '▲ Caution', tone: 'text-[#B45309]', headerBg: 'bg-[#FDE68A]' }
        : { label: '● Nominal', tone: 'text-[#047857]', headerBg: 'bg-[#BAE6FD]' };

  const handleReportSoreness = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setAiError(null);
    try {
      await onReportSoreness(zoneId, sorenessSeverity, sorenessNote);
      setShowSorenessForm(false);
      setSorenessNote('');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to log soreness report.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolve = async () => {
    setSubmitting(true);
    setAiError(null);
    try {
      await onResolveAnomaly(
        zoneId,
        `Executed ${protocol.label} NASA countermeasure protocol.`
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to mark anomaly resolved.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestGemini = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const resp = await fetch('/api/medical-guidance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          astronautName: astronaut.name,
          spacecraftName: spacecraft?.name ?? 'Orbital Station',
          zoneId,
          zoneLabel: protocol.label,
          zoneStatus: zoneStatus.severity,
          issueSummary: zoneStatus.reason,
          reportedSoreness: zoneStatus.sorenessReported ? zoneStatus.reason : undefined,
          mood: astronaut.mood,
          fatigue: astronaut.fatigue,
          stress: astronaut.stress,
          checklistCompletionPct,
          telemetry: astronaut.telemetry,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to retrieve NASA Gemini guidance');
      }
      setAiResult(data as GeminiGuidanceResult);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Guidance service unavailable');
    } finally {
      setAiLoading(false);
    }
  };

  const isAlert = zoneStatus.severity !== 'nominal';

  return (
    <aside
      aria-label={`${protocol.label} Diagnostics`}
      className="retro-window w-full max-h-full flex flex-col text-[#1E2433] overflow-hidden"
    >
      {/* Retro Window Title Bar */}
      <div
        className={`flex items-start justify-between gap-3 px-3.5 sm:px-4 py-2 sm:py-2.5 border-b-2 border-[#1E2433] shrink-0 ${statusMeta.headerBg}`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs">
            <span className={`font-bold whitespace-nowrap ${statusMeta.tone}`}>{statusMeta.label}</span>
            <span className="text-[#64748B]" aria-hidden="true">
              ·
            </span>
            <span className="text-[#334155] font-medium truncate">{protocol.systemName}</span>
          </div>
          <h3
            className="text-sm sm:text-base font-bold text-[#1E2433] mt-0.5 truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {protocol.label}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close diagnostic panel"
          className="min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 flex items-center justify-center p-1.5 sm:p-1 rounded border-[1.5px] border-[#1E2433] bg-[#FCFBFD] text-[#1E2433] hover:bg-white transition-colors shrink-0"
        >
          <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="p-3.5 sm:p-4 space-y-4 overflow-y-auto halo-scroll bg-[#FCFBFD] text-xs leading-relaxed">
        {/* What is wrong / Telemetry Finding */}
        <div>
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
            {isAlert ? 'Detected Condition & Driver' : 'Current Telemetry Status'}
          </h4>
          <p className="text-[#1E2433] font-medium">{zoneStatus.reason}</p>
        </div>

        {/* Why (Spaceflight Physiology) */}
        <div>
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
            Spaceflight Physiology Context
          </h4>
          <p className="text-[#334155]">{protocol.whatHappensInSpace}</p>
        </div>

        {/* NASA Actions to Take */}
        <div>
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-1.5">
            {zoneStatus.sorenessReported
              ? 'Soreness & Pain Countermeasures (NASA)'
              : 'NASA Countermeasures & Protocol'}
          </h4>
          <ul className="space-y-1.5 text-[#1E2433]">
            {(zoneStatus.sorenessReported
              ? protocol.sorenessActions
              : protocol.nasaCountermeasures
            ).map((step, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="font-mono font-bold text-[#5B4CE0] shrink-0">0{idx + 1}.</span>
                <span>{step}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-[#64748B]">
            Hardware: {protocol.hardwareReference}
          </p>
        </div>

        {/* Bryan Johnson Blueprint Pairing */}
        <div className="p-3 rounded-md bg-[#EDE7F6] border-[1.5px] border-[#1E2433]">
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#4C1D95] mb-1">
            Blueprint Anti-Aging Pairing
          </h4>
          <p className="text-[#1E2433]">{protocol.blueprintLongevityPairing}</p>
        </div>

        {/* Gemini AI Clinical Synthesis Result */}
        {aiError && (
          <div className="p-2.5 rounded-md border-[1.5px] border-[#1E2433] bg-[#FECDD3] text-[#1E2433] font-medium">
            {aiError}
          </div>
        )}

        {aiResult && (
          <div className="p-3 rounded-md border-[1.5px] border-[#1E2433] bg-[#E0F2FE] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#1E2433]">
                Gemini Flight Surgeon Briefing
              </span>
              <span className="text-[11px] font-mono font-semibold text-[#334155]">
                {aiResult.escalationLevel}
              </span>
            </div>
            <p className="text-[#1E2433] font-semibold">{aiResult.diagnosisSummary}</p>
            <p className="text-[#334155]">{aiResult.physiologicalCause}</p>
            <ul className="space-y-1 text-[#1E2433]">
              {(Array.isArray(aiResult.nasaCountermeasures) ? aiResult.nasaCountermeasures : []).map((item, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <span className="text-[#5B4CE0] font-bold shrink-0">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <p className="text-[#065F46] font-medium pt-1.5 border-t border-[#1E2433]/15">
              Blueprint Action: {aiResult.blueprintLongevityAction}
            </p>
          </div>
        )}

        {/* Soreness Reporting Form */}
        {showSorenessForm && canEdit && (
          <form
            onSubmit={handleReportSoreness}
            className="p-3 rounded-md border-[1.5px] border-[#1E2433] bg-[#FEF9E7] space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#1E2433]">Log Soreness / Pain</span>
              <div className="flex items-center gap-1 p-0.5 bg-white rounded-md border border-[#1E2433]">
                <button
                  type="button"
                  onClick={() => setSorenessSeverity('caution')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold whitespace-nowrap ${
                    sorenessSeverity === 'caution'
                      ? 'bg-[#FDE68A] text-[#1E2433]'
                      : 'text-[#64748B]'
                  }`}
                >
                  Sore / Mild
                </button>
                <button
                  type="button"
                  onClick={() => setSorenessSeverity('critical')}
                  className={`px-2 py-1 rounded text-[11px] font-semibold whitespace-nowrap ${
                    sorenessSeverity === 'critical'
                      ? 'bg-[#FECDD3] text-[#1E2433]'
                      : 'text-[#64748B]'
                  }`}
                >
                  Acute Pain
                </button>
              </div>
            </div>
            <textarea
              value={sorenessNote}
              onChange={(e) => setSorenessNote(e.target.value)}
              rows={2}
              maxLength={220}
              placeholder="Describe stiffness, pain trigger, or radiation concern..."
              className="w-full rounded-md border-[1.5px] border-[#1E2433] bg-white px-2.5 py-2 text-xs text-[#1E2433] placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#A78BFA]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSorenessForm(false)}
                className="px-2.5 py-1.5 text-[11px] font-medium text-[#475569] hover:text-[#1E2433]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="retro-btn px-3 py-1.5 rounded-md bg-[#FDE68A] text-[#1E2433] font-semibold text-[11px] disabled:opacity-50"
              >
                {submitting ? 'Logging...' : 'Submit Soreness'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Action Footer */}
      <div className="px-3.5 sm:px-4 py-2.5 sm:py-3 border-t-2 border-[#1E2433] bg-[#F5F2F8] flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={handleRequestGemini}
          disabled={aiLoading}
          className="retro-btn min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#DDD6FE] text-[#1E2433] font-semibold text-xs hover:bg-[#D0C6FC] disabled:opacity-50 whitespace-nowrap"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {aiLoading ? 'Synthesizing...' : 'Gemini NASA Briefing'}
        </button>

        {canEdit && !showSorenessForm && (
          <button
            type="button"
            onClick={() => setShowSorenessForm(true)}
            className="retro-btn min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#FDEFB2] text-[#1E2433] font-semibold text-xs whitespace-nowrap"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-[#B45309]" />
            It Hurts / Sore
          </button>
        )}

        {canEdit && isAlert && (
          <button
            type="button"
            onClick={handleResolve}
            disabled={submitting}
            className="retro-btn min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#9AEAD4] text-[#1E2433] font-semibold text-xs disabled:opacity-50 whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" />
            Mark Resolved
          </button>
        )}
      </div>
    </aside>
  );
};
