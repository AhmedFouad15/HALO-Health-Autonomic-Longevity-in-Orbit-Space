import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Sparkles, X } from 'lucide-react';
import { NASA_ZONE_PROTOCOLS } from '../data/nasaProtocols';
import { ZONE_TO_BODY_PARTS } from '../services/backendAdapter';
import {
  AnatomicalZoneId,
  AstronautRecord,
  BackendBodyPartId,
  GeminiGuidanceResult,
  SpacecraftRecord,
} from '../types/halo';

const ALL_BODY_PART_LABELS: Record<BackendBodyPartId, string> = {
  head: 'Head (Cranial)',
  brain: 'Brain (Neurological)',
  eyes: 'Eyes (Ocular)',
  neck: 'Neck (Cervical)',
  spine: 'Spine (Thoracic)',
  heart: 'Heart (Cardiac)',
  lungs: 'Lungs (Pulmonary)',
  chest: 'Chest (Thorax)',
  abdomen: 'Abdomen (Metabolic)',
  lower_back: 'Lower Back (Lumbar)',
  pelvis: 'Pelvis',
  left_shoulder: 'Left Shoulder',
  right_shoulder: 'Right Shoulder',
  legs: 'Legs (Vascular / Lower Limbs)',
  left_knee: 'Left Knee',
  right_knee: 'Right Knee',
};

interface BodyDiagnosticPanelProps {
  astronaut: AstronautRecord;
  spacecraft: SpacecraftRecord | null;
  zoneId: AnatomicalZoneId;
  checklistCompletionPct: number;
  canEdit: boolean;
  isMirrorView?: boolean;
  onClose: () => void;
  onReportSoreness: (
    zoneId: AnatomicalZoneId,
    level: 'caution' | 'critical',
    note: string,
    bodyPartId?: BackendBodyPartId,
    sorenessScore?: number
  ) => Promise<void>;
  onResolveAnomaly: (
    zoneId: AnatomicalZoneId,
    note: string
  ) => Promise<{ resolved: boolean; message: string } | void>;
}

export const BodyDiagnosticPanel: React.FC<BodyDiagnosticPanelProps> = ({
  astronaut,
  spacecraft,
  zoneId,
  checklistCompletionPct,
  canEdit,
  isMirrorView = false,
  onClose,
  onReportSoreness,
  onResolveAnomaly,
}) => {
  const protocol = NASA_ZONE_PROTOCOLS[zoneId];
  const zoneStatus = astronaut.zoneStatuses[zoneId] ?? {
    severity: 'nominal',
    reason: protocol.healthyGuidance,
  };

  const zoneParts = ZONE_TO_BODY_PARTS[zoneId] ?? ['chest'];

  const [showSorenessForm, setShowSorenessForm] = useState(false);
  const [selectedPartId, setSelectedPartId] = useState<BackendBodyPartId>(zoneParts[0]);
  const [sorenessScore, setSorenessScore] = useState<number>(5);
  const [sorenessNote, setSorenessNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [resolveNotice, setResolveNotice] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<GeminiGuidanceResult | null>(null);

  useEffect(() => {
    setShowSorenessForm(false);
    setSelectedPartId((ZONE_TO_BODY_PARTS[zoneId] ?? ['chest'])[0]);
    setSorenessScore(5);
    setSorenessNote('');
    setAiResult(null);
    setAiError(null);
    setResolveNotice(null);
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
      const derivedSeverity: 'caution' | 'critical' =
        sorenessScore >= 7 ? 'critical' : 'caution';
      await onReportSoreness(
        zoneId,
        derivedSeverity,
        sorenessNote,
        selectedPartId,
        sorenessScore
      );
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
    setResolveNotice(null);
    try {
      if (!zoneStatus.sorenessReported) {
        const res = await onResolveAnomaly(
          zoneId,
          `Requested resolution check on ${protocol.label}.`
        );
        const msg =
          res && typeof res === 'object' && 'message' in res
            ? res.message
            : 'Sensor-driven alert: resolves automatically when telemetry readings return to green.';
        setResolveNotice(msg);
        return;
      }
      const res = await onResolveAnomaly(
        zoneId,
        `Cleared manual soreness / executed ${protocol.label} countermeasure protocol.`
      );
      if (res && typeof res === 'object' && 'message' in res) {
        setResolveNotice(res.message);
      }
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
  const matchedConditions = zoneStatus.conditions ?? [];
  const detailedParts = zoneStatus.parts ?? [];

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
            <span className={`font-bold whitespace-nowrap ${statusMeta.tone}`}>
              {statusMeta.label}
            </span>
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
      <div className="p-3.5 sm:p-4 space-y-3.5 overflow-y-auto halo-scroll bg-[#FCFBFD] text-xs leading-relaxed">
        {/* Specific Body Parts Breakdown in this Zone */}
        {detailedParts.length > 0 && (
          <div className="space-y-1.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              Anatomical Sub-Parts ({detailedParts.length})
            </h4>
            <div className="flex flex-wrap gap-1.5">
              {detailedParts.map((part) => {
                const badgeBg =
                  part.status === 'red'
                    ? 'bg-[#FECDD3] text-[#9F1239]'
                    : part.status === 'yellow'
                      ? 'bg-[#FDE68A] text-[#92400E]'
                      : 'bg-[#D1FAE5] text-[#065F46]';
                const dot =
                  part.status === 'red' ? '✖' : part.status === 'yellow' ? '▲' : '●';
                return (
                  <span
                    key={part.id}
                    className={`px-2 py-0.5 rounded border border-[#1E2433] text-[11px] font-semibold ${badgeBg}`}
                  >
                    {dot} {part.label} ({part.id})
                  </span>
                );
              })}
            </div>
          </div>
        )}

        {/* What is wrong / Telemetry Finding */}
        <div>
          <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-1">
            {isAlert ? 'Detected Condition & Driver' : 'Current Telemetry Status'}
          </h4>
          <p className="text-[#1E2433] font-medium">{zoneStatus.reason}</p>
        </div>

        {/* Primary Advice from Backend Engine */}
        {zoneStatus.primaryAdvice && (
          <div className="p-2.5 rounded-md bg-[#F0FDF4] border-[1.5px] border-[#1E2433]">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#065F46] mb-1">
              Primary Clinical Guidance
            </h4>
            <p className="text-[#1E2433] font-medium">{zoneStatus.primaryAdvice}</p>
          </div>
        )}

        {/* Matched Diagnosis Engine Conditions */}
        {matchedConditions.length > 0 && (
          <div className="space-y-2.5">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
              Matched Conditions ({matchedConditions.length})
            </h4>
            {matchedConditions.map((cond) => {
              const isUnsourced = cond.evidenceLevel === 'unsourced_pasted_document';
              const evidenceLabel = isUnsourced
                ? 'Protocol reference, pending verification'
                : 'NASA Hazard Reference';
              const cardBorder =
                cond.severity === 'red' ? 'bg-[#FFF1F2]' : 'bg-[#FFFBEB]';

              return (
                <div
                  key={cond.conditionId}
                  className={`p-3 rounded-md border-[1.5px] border-[#1E2433] ${cardBorder} space-y-1.5`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-bold text-[#1E2433]">{cond.name}</span>
                    <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-white border border-[#1E2433]">
                      {cond.stage} · {cond.confidence} confidence
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span
                      className={`px-1.5 py-0.5 rounded font-semibold border border-[#1E2433]/40 ${
                        isUnsourced
                          ? 'bg-[#FEF3C7] text-[#92400E]'
                          : 'bg-[#DBEAFE] text-[#1E40AF]'
                      }`}
                    >
                      {evidenceLabel}
                    </span>
                  </div>

                  {Array.isArray(cond.evidenceUsed) && cond.evidenceUsed.length > 0 && (
                    <div className="text-[11px] text-[#334155]">
                      <strong className="text-[#1E2433]">Evidence used:</strong>{' '}
                      {cond.evidenceUsed.join('; ')}
                    </div>
                  )}

                  {Array.isArray(cond.evidenceMissing) && cond.evidenceMissing.length > 0 && (
                    <div className="text-[11px] text-[#B45309] font-medium">
                      <strong>Evidence missing:</strong> {cond.evidenceMissing.join(', ')}
                    </div>
                  )}

                  {Array.isArray(cond.guidanceSteps) && cond.guidanceSteps.length > 0 && (
                    <ul className="space-y-1 pt-1 text-[11px] text-[#1E2433]">
                      {cond.guidanceSteps.map((step, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="font-mono font-bold text-[#5B4CE0] shrink-0">
                            {i + 1}.
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}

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

        {resolveNotice && (
          <div
            role="status"
            className="p-2.5 rounded-md border-[1.5px] border-[#1E2433] bg-[#FEF3C7] text-[#92400E] font-semibold"
          >
            {resolveNotice}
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
              {(Array.isArray(aiResult.nasaCountermeasures)
                ? aiResult.nasaCountermeasures
                : []
              ).map((item, i) => (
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

        {/* Soreness Reporting Form with Specific Body Part Dropdown & 0-10 Level */}
        {showSorenessForm && canEdit && (
          <form
            onSubmit={handleReportSoreness}
            className="p-3 rounded-md border-[1.5px] border-[#1E2433] bg-[#FEF9E7] space-y-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-[#1E2433]">Log Specific Body-Part Soreness</span>
              <span className="font-mono font-bold text-[#5B4CE0]">{sorenessScore}/10</span>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="body-part-select"
                className="block text-[11px] font-semibold text-[#334155]"
              >
                Body Part
              </label>
              <select
                id="body-part-select"
                value={selectedPartId}
                onChange={(e) => setSelectedPartId(e.target.value as BackendBodyPartId)}
                className="w-full rounded-md border-[1.5px] border-[#1E2433] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#1E2433]"
              >
                <optgroup label={`Parts in ${protocol.label}`}>
                  {zoneParts.map((pId) => (
                    <option key={pId} value={pId}>
                      {ALL_BODY_PART_LABELS[pId] ?? pId}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="All 16 Body Parts">
                  {(Object.keys(ALL_BODY_PART_LABELS) as BackendBodyPartId[]).map((pId) => (
                    <option key={`all-${pId}`} value={pId}>
                      {ALL_BODY_PART_LABELS[pId]}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <span className="font-semibold text-[#334155]">Soreness Level (0–10)</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setSorenessScore(0)}
                    className={`px-1.5 py-0.5 rounded border border-[#1E2433] text-[10px] font-semibold ${
                      sorenessScore === 0 ? 'bg-[#D1FAE5]' : 'bg-white'
                    }`}
                  >
                    0 Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setSorenessScore(5)}
                    className={`px-1.5 py-0.5 rounded border border-[#1E2433] text-[10px] font-semibold ${
                      sorenessScore >= 4 && sorenessScore < 7 ? 'bg-[#FDE68A]' : 'bg-white'
                    }`}
                  >
                    5 Mild
                  </button>
                  <button
                    type="button"
                    onClick={() => setSorenessScore(7)}
                    className={`px-1.5 py-0.5 rounded border border-[#1E2433] text-[10px] font-semibold ${
                      sorenessScore >= 7 ? 'bg-[#FECDD3]' : 'bg-white'
                    }`}
                  >
                    7 Acute
                  </button>
                </div>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                value={sorenessScore}
                onChange={(e) => setSorenessScore(Number(e.target.value))}
                className="w-full accent-[#5B4CE0] cursor-pointer"
              />
            </div>

            <textarea
              value={sorenessNote}
              onChange={(e) => setSorenessNote(e.target.value)}
              rows={2}
              maxLength={220}
              placeholder="Describe stiffness, joint soreness, or pain trigger..."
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
                {submitting ? 'Logging...' : `Submit (${selectedPartId}: ${sorenessScore}/10)`}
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

        {canEdit && !isMirrorView && !showSorenessForm && (
          <button
            type="button"
            onClick={() => setShowSorenessForm(true)}
            className="retro-btn min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#FDEFB2] text-[#1E2433] font-semibold text-xs whitespace-nowrap"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-[#B45309]" />
            It Hurts / Sore
          </button>
        )}

        {canEdit && (isAlert || zoneStatus.sorenessReported) && (
          <button
            type="button"
            onClick={handleResolve}
            disabled={submitting}
            className="retro-btn min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#9AEAD4] text-[#1E2433] font-semibold text-xs disabled:opacity-50 whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[#047857]" />
            {zoneStatus.sorenessReported ? 'Mark Resolved (Clear Soreness 0/10)' : 'Mark Resolved'}
          </button>
        )}
      </div>
    </aside>
  );
};
