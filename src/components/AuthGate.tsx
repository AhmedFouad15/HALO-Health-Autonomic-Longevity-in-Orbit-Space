import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase';

export const AuthGate: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to sign in with Google. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full halo-canvas-bg text-[#1E2433] flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-4xl retro-window overflow-hidden">
        {/* Retro OS Title Bar */}
        <div className="px-3.5 sm:px-4 py-2 sm:py-2.5 bg-[#DDD6FE] border-b-2 border-[#1E2433] flex items-center justify-between gap-4">
          <span
            className="text-xs font-bold tracking-wide text-[#1E2433] truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            HALO Orbital Workstation · Mission Access
          </span>
          <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
            <span className="w-3 h-3 border-[1.5px] border-[#1E2433] bg-[#FCFBFD]" />
            <span className="w-3 h-3 border-[1.5px] border-[#1E2433] bg-[#FCFBFD]" />
            <span className="w-3 h-3 border-[1.5px] border-[#1E2433] bg-[#FDE68A]" />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2">
          {/* Left Mission Visual */}
          <div className="relative min-h-[190px] sm:min-h-[260px] md:min-h-[290px] bg-[#1E2433] flex flex-col justify-end p-5 sm:p-6 border-b-2 md:border-b-0 md:border-r-2 border-[#1E2433]">
            <img
              src="/assets/aistudio/logo_halo_05d85299.jpeg"
              alt="HALO Space Mission Emblem"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-90"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#161B29] via-[#161B29]/50 to-transparent" />
            <div className="relative z-10 space-y-1.5">
              <p className="text-[11px] sm:text-xs font-mono tracking-wider text-[#99F6E4]">
                NASA SPACE APPS CHALLENGE
              </p>
              <h1
                className="text-xl sm:text-2xl font-bold text-white leading-tight"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                HALO: Health &amp; Autonomic Longevity in Orbit
              </h1>
            </div>
          </div>

          {/* Right Sign-In Panel */}
          <div className="p-5 sm:p-8 bg-[#FCFBFD] flex flex-col justify-between gap-5 sm:gap-6">
            <div className="space-y-4">
              <div className="space-y-2">
                <h2
                  className="text-xl font-bold text-[#1E2433]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Calm Orbital Telemetry &amp; Longevity
                </h2>
                <p className="text-sm text-[#475569] leading-relaxed">
                  Synchronize Oura Ring biometrics, spacecraft environmental telemetry, and Bryan
                  Johnson&apos;s Blueprint anti-aging protocol between orbital crews and Earth
                  Command Center.
                </p>
              </div>

              <div className="space-y-2.5 pt-3 border-t-[1.5px] border-[#1E2433]/15 text-xs text-[#334155]">
                <div>
                  <span className="text-[#5B4CE0] font-mono font-semibold">01. </span>
                  Interactive 3D anatomical hologram with yellow/red anomaly triage
                </div>
                <div>
                  <span className="text-[#0D9488] font-mono font-semibold">02. </span>
                  Daily Blueprint longevity checklist &amp; calm mood/fatigue check-ins
                </div>
                <div>
                  <span className="text-[#5B4CE0] font-mono font-semibold">03. </span>
                  NASA countermeasure guidance &amp; Earth Flight Surgeon live mirror
                </div>
              </div>
            </div>

            <div className="space-y-3">
              {error && (
                <div className="p-3 rounded-md border-[1.5px] border-[#1E2433] bg-[#FECDD3] text-xs text-[#1E2433] font-medium">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="retro-btn w-full min-h-[44px] inline-flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-md bg-[#9AEAD4] text-[#1E2433] font-semibold text-sm hover:bg-[#82E3C9] disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4" />
                {loading ? 'Authenticating...' : 'Sign In with Google to Enter HALO'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
