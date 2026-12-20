import React, {useState} from 'react';
import {AlertCircle, CheckCircle2, Moon, Sun, Zap} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import type {ThemeMode} from '../hooks/useTheme';
import {reportError} from '../lib/errors';
import {PWAInstallButton} from './PWAInstallButton';

type AuthMode = 'signin' | 'signup' | 'reset';

interface AuthGateProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({theme, onToggleTheme}) => {
  const {configured, signIn, signUp, resetPassword} = useAuth();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim()) {
      setError('Enter your email address.');
      return;
    }

    if (mode !== 'reset' && password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signup' && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'signin') {
        await signIn(email, password);
      } else if (mode === 'signup') {
        const res = await signUp(email, password);
        if (res.needsEmailConfirmation) {
          setNotice('Account created. Check your email to confirm and sign in.');
          setMode('signin');
          setPassword('');
          setConfirmPassword('');
        }
      } else {
        await resetPassword(email);
        setNotice('Reset link sent if an account exists for that email.');
        setMode('signin');
      }
    } catch (err) {
      const fallback =
        mode === 'signin'
          ? 'Could not sign in. Please try again.'
          : mode === 'signup'
            ? 'Could not create account. Please try again.'
            : 'Could not send reset email. Please try again.';
      setError(reportError('AuthGate', err, fallback));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <header className="flex items-center justify-between gap-4 px-5 sm:px-8 h-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <div className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-900 dark:bg-blue-600 text-white">
            <Zap className="w-4 h-4" aria-hidden="true" />
          </span>
          <span className="text-base font-semibold tracking-tight">EnergyMeter</span>
        </div>
        <div className="flex items-center gap-2">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 sm:p-8">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            {!configured
              ? 'Supabase setup required'
              : mode === 'signin'
                ? 'Sign in to EnergyMeter'
                : mode === 'signup'
                  ? 'Create your account'
                  : 'Reset password'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            {!configured
              ? 'Configure your public Supabase environment variables to connect authentication, device registration, and telemetry.'
              : mode === 'signin'
                ? 'Manage your ESP32 energy meters and monitor power telemetry.'
                : mode === 'signup'
                  ? 'Each account isolates its own device profiles, groups, and telemetry.'
                  : 'We will email a secure link to choose a new password.'}
          </p>

          {!configured ? (
            <div className="mt-6 space-y-4">
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-amber-900 dark:text-amber-200">
                <p className="font-medium">Missing client configuration</p>
                {/* <p className="mt-1 text-xs leading-relaxed">
                  Add the following public variables to your environment and rebuild. Never place{' '}
                  <span className="font-mono">SUPABASE_SERVICE_ROLE_KEY</span> in client variables.
                </p> */}
              </div>
              {/* <pre className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto">
{`VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-or-publishable-key`}
              </pre> */}
              {/* <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-decimal list-inside">
                <li>
                  Expose the <span className="font-mono">energy_monitor</span> schema in Supabase Project Settings → Data API.
                </li>
                <li>Apply the SQL migrations in <span className="font-mono">supabase/migrations/</span>.</li>
                <li>Deploy <span className="font-mono">telemetry-ingest</span> and <span className="font-mono">register-device</span> Edge Functions.</li>
              </ol> */}
            </div>
          ) : (
            <>
              {error && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-sm text-red-800 dark:text-red-200"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {notice && (
                <div
                  role="status"
                  className="mt-5 flex items-start gap-2.5 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-sm text-emerald-800 dark:text-emerald-200"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{notice}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                  >
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1.5 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                  />
                </div>

                {mode !== 'reset' && (
                  <div>
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="auth-password"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                      >
                        Password
                      </label>
                      {mode === 'signin' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('reset');
                            setError(null);
                            setNotice(null);
                          }}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <input
                      id="auth-password"
                      type="password"
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="mt-1.5 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                    />
                  </div>
                )}

                {mode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-password-confirm"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-300"
                    >
                      Confirm password
                    </label>
                    <input
                      id="auth-password-confirm"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={6}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="••••••••"
                      className="mt-1.5 block w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[44px] rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  {busy
                    ? 'Please wait…'
                    : mode === 'signin'
                      ? 'Sign in'
                      : mode === 'signup'
                        ? 'Create account'
                        : 'Send reset link'}
                </button>
              </form>

              <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 text-center text-sm text-slate-600 dark:text-slate-400">
                {mode === 'signin' ? (
                  <>
                    New to EnergyMeter?{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setMode('signup');
                        setError(null);
                        setNotice(null);
                      }}
                      className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Create an account
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signin');
                      setError(null);
                      setNotice(null);
                    }}
                    className="font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    Back to sign in
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
};
