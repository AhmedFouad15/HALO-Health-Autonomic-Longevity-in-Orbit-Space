import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { AstronautWorkspace } from './components/AstronautWorkspace';
import { AuthGate } from './components/AuthGate';
import { CommandCenterView } from './components/CommandCenterView';
import { TopTelemetryBar } from './components/TopTelemetryBar';
import { getTodayDateKey } from './data/seedFleet';
import { auth, isDemoModeEnabled } from './firebase';
import {
  getBackendConnectionState,
  subscribeBackendConnectionState,
} from './services/backendApi';
import {
  ensureUserAndFleetSeeded,
  reconcileAstronautVitalsPenalty,
  reportZoneSoreness,
  resolveZoneAnomaly,
  saveChecklistAndTelemetry,
  simulateMissedVitalsDay,
  simulateNextVitalsDay,
  submitActisResult,
  submitCommandDirective,
  submitEvaLog,
  submitSymptomCheck,
  subscribeAstronauts,
  subscribeChecklist,
  subscribeReports,
  subscribeSpacecrafts,
  triggerTelemetryScenario,
  updateVitalsTargetTime,
} from './services/haloService';
import {
  AstronautRecord,
  BackendConnectionState,
  DailyChecklistRecord,
  MedicalReportRecord,
  SpacecraftRecord,
  WorkspaceView,
} from './types/halo';

const DEMO_USER = {
  uid: 'demo-operator',
  email: 'demo-operator@halo.space',
  displayName: 'Flight Operator (Demo Mode)',
} as unknown as User;

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected application error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('HALO Runtime ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen halo-canvas-bg text-[#1E2433] flex items-center justify-center p-6">
          <div className="max-w-lg w-full retro-window overflow-hidden">
            <div className="px-4 py-2.5 bg-[#FECDD3] border-b-2 border-[#1E2433] flex items-center justify-between">
              <h1
                className="text-sm font-bold text-[#1E2433]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                HALO Interface Recovery
              </h1>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs text-[#334155] font-mono break-all bg-[#F8F6FA] p-3 rounded-md border border-[#1E2433]/25">
                {this.state.message}
              </p>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="retro-btn px-4 py-2 rounded-md bg-[#9AEAD4] text-xs font-semibold text-[#1E2433]"
              >
                Reload Workstation
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function AppContent() {
  const demoMode = isDemoModeEnabled();
  const [authReady, setAuthReady] = useState<boolean>(demoMode);
  const [user, setUser] = useState<User | null>(demoMode ? DEMO_USER : null);
  const [bootError, setBootError] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [backendConnection, setBackendConnection] = useState<BackendConnectionState>(() =>
    getBackendConnectionState()
  );

  const [activeView, setActiveView] = useState<WorkspaceView>('astronaut');
  const [isAdmin, setIsAdmin] = useState<boolean>(demoMode);
  const [ownedAstronautId, setOwnedAstronautId] = useState<string | null>(
    demoMode ? '1' : null
  );
  const [spacecrafts, setSpacecrafts] = useState<SpacecraftRecord[]>([]);
  const [astronauts, setAstronauts] = useState<AstronautRecord[]>([]);
  const [activeAstronautId, setActiveAstronautId] = useState<string>(
    demoMode ? '1' : 'ast-elena-vance'
  );
  const [checklist, setChecklist] = useState<DailyChecklistRecord | null>(null);
  const [reports, setReports] = useState<MedicalReportRecord[]>([]);

  useEffect(() => {
    if (!demoMode) return;
    return subscribeBackendConnectionState(setBackendConnection);
  }, [demoMode]);

  useEffect(() => {
    if (demoMode) {
      setUser(DEMO_USER);
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, [demoMode]);

  useEffect(() => {
    if (!user) {
      setSpacecrafts([]);
      setAstronauts([]);
      setChecklist(null);
      setReports([]);
      setIsAdmin(false);
      setOwnedAstronautId(null);
      return;
    }

    let cancelled = false;
    let unsubSpacecrafts: (() => void) | null = null;
    let unsubAstronauts: (() => void) | null = null;

    const handleSyncError = (err: Error) => {
      if (cancelled) return;
      if (!demoMode) {
        setBootError(err.message);
      }
    };

    const init = async () => {
      setSeeding(true);
      setBootError(null);
      try {
        const {
          activeAstronautId: initialAstId,
          ownedAstronautId: myAstId,
          preferredView,
          isAdmin: adminFlag,
        } = await ensureUserAndFleetSeeded(user);
        if (cancelled) return;
        setIsAdmin(adminFlag);
        setOwnedAstronautId(myAstId);
        setActiveAstronautId(initialAstId);
        setActiveView(adminFlag ? preferredView : 'astronaut');

        unsubSpacecrafts = subscribeSpacecrafts((items) => {
          if (!cancelled) setSpacecrafts(items);
        }, handleSyncError);
        unsubAstronauts = subscribeAstronauts((items) => {
          if (!cancelled) setAstronauts(items);
        }, handleSyncError);
      } catch (err) {
        if (!cancelled && !demoMode) {
          setBootError(err instanceof Error ? err.message : 'Failed to synchronize mission data');
        }
      } finally {
        if (!cancelled) setSeeding(false);
      }
    };

    void init();

    return () => {
      cancelled = true;
      if (unsubSpacecrafts) unsubSpacecrafts();
      if (unsubAstronauts) unsubAstronauts();
    };
  }, [user, demoMode]);

  useEffect(() => {
    if (!user || !activeAstronautId || astronauts.length === 0) return;
    const exists = astronauts.some((a) => a.id === activeAstronautId);
    const targetId = exists ? activeAstronautId : astronauts[0].id;
    if (targetId !== activeAstronautId) {
      setActiveAstronautId(targetId);
      return;
    }

    const today = getTodayDateKey();
    const unsubChecklist = subscribeChecklist(
      targetId,
      today,
      setChecklist,
      (err) => {
        if (!demoMode) setBootError(err.message);
      }
    );
    const unsubReports = subscribeReports(
      targetId,
      setReports,
      (err) => {
        if (!demoMode) setBootError(err.message);
      }
    );

    return () => {
      unsubChecklist();
      unsubReports();
    };
  }, [user, activeAstronautId, astronauts.length, demoMode]);

  const activeAstronaut =
    astronauts.find((a) => a.id === activeAstronautId) ?? astronauts[0] ?? null;
  const activeSpacecraft = activeAstronaut
    ? spacecrafts.find((s) => s.id === activeAstronaut.spacecraftId) ?? null
    : null;
  const effectiveView: WorkspaceView = isAdmin ? activeView : 'astronaut';

  useEffect(() => {
    if (!user || !activeAstronaut) return;
    if (activeAstronaut.ownerUid !== user.uid && !isAdmin) return;
    void reconcileAstronautVitalsPenalty(activeAstronaut).catch((err) => {
      console.error('Failed to reconcile daily vitals penalty:', err);
    });
  }, [user, activeAstronaut?.id, activeAstronaut?.vitalsTracking?.lastSubmissionDate, isAdmin]);

  if (!authReady) {
    return (
      <div className="min-h-screen halo-canvas-bg text-[#1E2433] flex items-center justify-center p-6">
        <div className="retro-window px-6 py-4 text-sm font-mono">
          Initializing HALO orbital telemetry...
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  if (bootError && !demoMode) {
    return (
      <div className="min-h-screen halo-canvas-bg text-[#1E2433] flex items-center justify-center p-6">
        <div className="max-w-lg w-full retro-window overflow-hidden">
          <div className="px-4 py-2.5 bg-[#FECDD3] border-b-2 border-[#1E2433] flex items-center justify-between">
            <h1
              className="text-sm font-bold text-[#1E2433]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              HALO Telemetry Sync Interrupted
            </h1>
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="w-2.5 h-2.5 border border-[#1E2433] bg-[#FCFBFD]" />
              <span className="w-2.5 h-2.5 border border-[#1E2433] bg-[#FCFBFD]" />
            </div>
          </div>
          <div className="p-5 space-y-4">
            <p className="text-xs text-[#334155] font-mono break-all bg-[#F8F6FA] p-3 rounded-md border border-[#1E2433]/25">
              {bootError}
            </p>
            <button
              type="button"
              onClick={() => void signOut(auth)}
              className="retro-btn px-4 py-2 rounded-md bg-[#FDE68A] text-xs font-semibold text-[#1E2433]"
            >
              Sign Out &amp; Retry
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (seeding || !activeAstronaut) {
    return (
      <div className="min-h-screen halo-canvas-bg text-[#1E2433] flex flex-col items-center justify-center p-6 gap-3">
        {backendConnection.status === 'unreachable' && (
          <div
            role="alert"
            className="retro-window max-w-lg w-full px-4 py-3 bg-[#FECDD3] text-xs font-bold text-[#9F1239]"
          >
            ✖ BACKEND UNREACHABLE — {backendConnection.message || 'Cannot connect to SQLite API'}.
            Retrying automatically every 5s...
          </div>
        )}
        <div className="retro-window px-6 py-4 text-sm font-mono">
          Synchronizing orbital fleet &amp; Oura telemetry...
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full flex flex-col halo-canvas-bg text-[#1E2433] overflow-hidden">
      <TopTelemetryBar
        activeView={effectiveView}
        onChangeView={(view) => setActiveView(isAdmin ? view : 'astronaut')}
        activeAstronaut={effectiveView === 'astronaut' ? activeAstronaut : null}
        activeSpacecraft={effectiveView === 'astronaut' ? activeSpacecraft : null}
        userEmail={user.email}
        isAdmin={isAdmin}
        onSignOut={() => {
          if (!demoMode) void signOut(auth);
        }}
        backendConnection={demoMode ? backendConnection : undefined}
      />

      {effectiveView === 'astronaut' ? (
        <AstronautWorkspace
          astronauts={astronauts}
          activeAstronaut={activeAstronaut}
          activeSpacecraft={activeSpacecraft}
          checklist={checklist}
          reports={reports}
          currentUserUid={user.uid}
          ownedAstronautId={ownedAstronautId}
          isAdmin={isAdmin}
          onSelectAstronaut={setActiveAstronautId}
          onSaveChecklist={async (payload) => {
            return await saveChecklistAndTelemetry({
              astronaut: activeAstronaut,
              user,
              ...payload,
            });
          }}
          onUpdateVitalsTargetTime={async (targetTime) => {
            await updateVitalsTargetTime({
              astronaut: activeAstronaut,
              targetTime,
            });
          }}
          onSimulateMissedDay={async () => {
            await simulateMissedVitalsDay({
              astronaut: activeAstronaut,
              user,
            });
          }}
          onSimulateNextDay={async () => {
            return await simulateNextVitalsDay({
              astronaut: activeAstronaut,
              user,
            });
          }}
          onReportSoreness={async (zoneId, level, note, bodyPartId, sorenessScore) => {
            await reportZoneSoreness({
              astronaut: activeAstronaut,
              user,
              zoneId,
              sorenessLevel: level,
              sorenessScore,
              bodyPartId,
              note,
              habits: checklist?.habits ?? {},
            });
          }}
          onResolveAnomaly={async (zoneId, note) => {
            return await resolveZoneAnomaly({
              astronaut: activeAstronaut,
              user,
              zoneId,
              habits: checklist?.habits ?? {},
              resolutionNote: note,
              actorName: activeAstronaut.name,
            });
          }}
          onTriggerScenario={async (scenario) => {
            await triggerTelemetryScenario({
              astronaut: activeAstronaut,
              user,
              scenario,
              habits: checklist?.habits ?? {},
            });
          }}
          onSubmitSymptom={async ({ symptomKey, severity, bodyPartId }) => {
            await submitSymptomCheck({
              astronautId: activeAstronaut.id,
              symptomKey,
              severity,
              bodyPartId,
            });
          }}
          onSubmitActis={async (dDimerNgMl) => {
            await submitActisResult({
              astronautId: activeAstronaut.id,
              dDimerNgMl,
            });
          }}
          onSubmitEva={async (startTimeIso, endTimeIso) => {
            await submitEvaLog({
              astronautId: activeAstronaut.id,
              startTimeIso,
              endTimeIso,
            });
          }}
        />
      ) : (
        <CommandCenterView
          spacecrafts={spacecrafts}
          astronauts={astronauts}
          currentUserUid={user.uid}
          isAdmin={isAdmin}
          onResolveAnomaly={async (ast, zoneId, habits, note) => {
            return await resolveZoneAnomaly({
              astronaut: ast,
              user,
              zoneId,
              habits,
              resolutionNote: note,
              actorName: 'Earth Flight Surgeon',
            });
          }}
          onSendDirective={async (astronautId, title, detail, zoneId) => {
            await submitCommandDirective({
              astronautId,
              user,
              title,
              detail,
              zoneId,
            });
          }}
          onReportSoreness={async (ast, zoneId, level, habits, note) => {
            await reportZoneSoreness({
              astronaut: ast,
              user,
              zoneId,
              sorenessLevel: level,
              note,
              habits,
            });
          }}
          onTriggerScenario={async (ast, scenario) => {
            await triggerTelemetryScenario({
              astronaut: ast,
              user,
              scenario,
              habits: {},
            });
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AppContent />
    </AppErrorBoundary>
  );
}
