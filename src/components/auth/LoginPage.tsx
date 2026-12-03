import React, { useEffect, useState } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldCheck,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Sun,
  Moon,
  Building2,
  User as UserIcon,
  PackageCheck,
  FileCheck2,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useTheme } from '@/src/context/ThemeContext';
import { useToast } from '@/src/context/ToastContext';
import { CouncilEmblem } from '@/src/components/common/CouncilEmblem';
import { FIREBASE_PROJECT_ID } from '@/src/firebase/client';

type AuthPanelMode = 'login' | 'forgot' | 'first_setup';

const APP_VERSION = 'v1.0.0';

export function LoginPage() {
  const {
    firebaseUser,
    appConfig,
    configLoading,
    authNotice,
    profileError,
    clearAuthNotice,
    retryProfileLoad,
    signIn,
    signInWithGoogle,
    setupFirstAdmin,
    sendPasswordReset,
    logout,
    getLockoutRemainingMs,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();

  const [mode, setMode] = useState<AuthPanelMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [councilName, setCouncilName] = useState('North Harbor Local Council');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [showProviderGuide, setShowProviderGuide] = useState(false);
  const [lockRemainingMs, setLockRemainingMs] = useState(0);

  useEffect(() => {
    if (!configLoading && appConfig.initialized && mode === 'first_setup') {
      setMode('login');
    }
  }, [configLoading, appConfig.initialized, mode]);

  useEffect(() => {
    const check = () => setLockRemainingMs(getLockoutRemainingMs(email));
    check();
    const id = window.setInterval(check, 1000);
    return () => window.clearInterval(id);
  }, [email, getLockoutRemainingMs]);

  const formatCountdown = (ms: number) => {
    const totalSecs = Math.ceil(ms / 1000);
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setShowProviderGuide(false);
    clearAuthNotice();

    if (!email.trim() || !password) {
      setErrorMsg('Please enter both your official email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn(email, password);
      showToast('Signed in', 'success', 'Welcome back to the council inventory workspace.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in.';
      if (msg === 'AUTH_EMAIL_PASSWORD_DISABLED') {
        setShowProviderGuide(true);
        setErrorMsg(
          'Email/Password authentication is not enabled yet in your Firebase project.'
        );
      } else {
        setErrorMsg(msg);
      }
      setLockRemainingMs(getLockoutRemainingMs(email));
    } finally {
      setSubmitting(false);
    }
  };

  const handleFirstSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setShowProviderGuide(false);

    if (!councilName.trim() || councilName.trim().length < 2) {
      setErrorMsg('Please enter your Local Council name.');
      return;
    }
    if (!fullName.trim() || fullName.trim().length < 2) {
      setErrorMsg('Please enter the Administrator full name.');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setErrorMsg('Please enter a valid official email address.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Administrator password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await setupFirstAdmin({
        email,
        password,
        fullName,
        councilName,
      });
      showToast(
        'Council System Initialized',
        'success',
        'Administrator account created and permissions configured.'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Initial setup failed.';
      if (msg === 'AUTH_EMAIL_PASSWORD_DISABLED') {
        setShowProviderGuide(true);
        setErrorMsg(
          'Email/Password sign-in must be enabled in Firebase Authentication before creating the Administrator account.'
        );
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setResetSent(false);
    if (!email.trim() || !email.includes('@')) {
      setErrorMsg('Please enter the email address registered to your council account.');
      return;
    }

    setSubmitting(true);
    try {
      await sendPasswordReset(email);
      setResetSent(true);
      showToast('Password reset link sent', 'success', `Check ${email.trim()} for instructions.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to send reset email.';
      if (msg === 'AUTH_EMAIL_PASSWORD_DISABLED') {
        setShowProviderGuide(true);
        setErrorMsg('Email/Password sign-in is not yet enabled in Firebase Console.');
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setShowProviderGuide(false);
    clearAuthNotice();
    setSubmitting(true);
    try {
      await signInWithGoogle(councilName);
      showToast('Signed in', 'success', 'Welcome to the council inventory workspace.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setSubmitting(false);
    }
  };

  const providerUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`;

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F7FA] dark:bg-slate-950 lg:flex-row">
      {/* Left 55%: Deep Navy Civic Identity Panel with Subtle Geometric Pattern */}
      <div className="relative flex flex-col justify-between overflow-hidden bg-[#0F2A4A] px-8 py-10 text-white lg:w-[55%] lg:px-16 lg:py-14">
        {/* Subtle geometric architectural SVG pattern */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.07]"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="civic-geo" width="64" height="64" patternUnits="userSpaceOnUse">
              <path
                d="M 64 0 L 0 0 0 64"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="1"
              />
              <path
                d="M 0 64 L 64 0"
                fill="none"
                stroke="#0F9D8A"
                strokeWidth="0.75"
              />
              <circle cx="32" cy="32" r="2" fill="#FFFFFF" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#civic-geo)" />
        </svg>

        <div className="relative z-10 flex items-center gap-4">
          <CouncilEmblem
            logoDataUrl={appConfig.logoDataUrl}
            councilName={appConfig.councilName}
            size="lg"
          />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0F9D8A]">
              Municipal Supply Chain &amp; Asset Portal
            </p>
            <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">
              {appConfig.councilName}
            </h1>
          </div>
        </div>

        <div className="relative z-10 my-10 max-w-xl lg:my-0">
          <div className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1 text-xs font-medium text-slate-200">
            <span className="h-1.5 w-1.5 rounded-full bg-[#0F9D8A]" />
            CivicStore Enterprise Registry
          </div>
          <h2 className="mt-5 text-balance text-3xl font-semibold leading-tight tracking-tight text-white lg:text-4xl">
            Transparent council stock control, procurement &amp; audit governance.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-300 sm:text-base">
            Centralized inventory management engineered for municipal departments, stores
            custodians, and executive oversight.
          </p>

          {/* 3 Feature Highlights with Lucide Icons */}
          <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F9D8A]/20 text-[#0F9D8A]">
                <ShieldCheck className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <p className="mt-3 text-sm font-semibold text-white">Role-Based Access</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                Permissions and cost valuation visibility enforced per council rank.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F9D8A]/20 text-[#0F9D8A]">
                <PackageCheck className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <p className="mt-3 text-sm font-semibold text-white">Verified Stock &amp; POs</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                Mandatory purchase order records and dual-custody issuance logs.
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F9D8A]/20 text-[#0F9D8A]">
                <FileCheck2 className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <p className="mt-3 text-sm font-semibold text-white">Immutable Trail</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                Permanent, tamper-proof ledger with automatic 30-minute session lock.
              </p>
            </div>
          </div>
        </div>

        <div className="relative z-10 border-t border-white/10 pt-5 text-xs text-slate-400">
          {appConfig.councilSubtitle || 'Local Council Stock & Inventory Management Office'}
        </div>
      </div>

      {/* Right 45%: Clean White Card Form Panel */}
      <div className="relative flex flex-1 flex-col justify-between px-6 py-8 sm:px-10 lg:w-[45%] lg:px-14">
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" strokeWidth={1.75} />
                Light Mode
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-slate-600" strokeWidth={1.75} />
                Dark Mode
              </>
            )}
          </button>
        </div>

        <div className="mx-auto my-6 w-full max-w-md">
          {authNotice && (
            <div
              role="status"
              className="mb-5 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.75} />
              <p className="leading-relaxed">{authNotice}</p>
            </div>
          )}

          {firebaseUser && (
            <div
              role="status"
              className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100"
            >
              <p className="font-semibold">
                Authenticated as {firebaseUser.email || firebaseUser.uid}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
                {profileError ||
                  'Your authentication succeeded, but your council staff profile is still waiting to load or initialize.'}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    setErrorMsg(null);
                    try {
                      await retryProfileLoad();
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="rounded-lg bg-[#0F2A4A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163861] disabled:opacity-60"
                >
                  {submitting ? 'Opening Workspace...' : 'Enter Workspace'}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void logout()}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
                >
                  Sign Out &amp; Switch Account
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" strokeWidth={1.75} />
              <div>
                <p className="font-medium leading-relaxed">{errorMsg}</p>
                {lockRemainingMs > 0 && (
                  <p className="mt-1 font-mono text-xs font-semibold text-red-700 dark:text-red-300">
                    Lockout timer: {formatCountdown(lockRemainingMs)}
                  </p>
                )}
              </div>
            </div>
          )}

          {showProviderGuide && (
            <div className="mb-6 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-sm text-slate-800 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-slate-200">
              <p className="font-semibold text-[#0F2A4A] dark:text-teal-300">
                Action Required: Enable Email/Password Sign-In
              </p>
              <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                <li>Open your Firebase Authentication Sign-in Providers console.</li>
                <li>Click <strong>Email/Password</strong>, toggle <strong>Enable</strong> on, and click <strong>Save</strong>.</li>
                <li>Return here and submit the form again.</li>
              </ol>
              <a
                href={providerUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F9D8A] underline underline-offset-2 hover:text-[#0D8777]"
              >
                Open Firebase Authentication Providers
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
              </a>
            </div>
          )}

          {configLoading ? (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-8 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="h-6 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-64 animate-pulse rounded bg-slate-100 dark:bg-slate-800/60" />
              <div className="h-10 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60" />
              <div className="h-10 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60" />
            </div>
          ) : mode === 'first_setup' ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
              {!appConfig.initialized && (
                <div className="mb-6 flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setErrorMsg(null);
                    }}
                    className="flex-1 rounded-md px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('first_setup');
                      setErrorMsg(null);
                    }}
                    className="flex-1 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2A4A] shadow-xs dark:bg-slate-900 dark:text-teal-300"
                  >
                    First-Time Admin Setup
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2 text-[#0F9D8A]">
                <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Initial Provisioning
                </span>
              </div>
              <h3 className="mt-2 text-2xl font-semibold text-slate-900 dark:text-slate-100">
                Create Administrator Account
              </h3>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                Configure your council office profile and founding Administrator login.
              </p>

              <form onSubmit={handleFirstSetup} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="setup-council"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Council Office Name
                  </label>
                  <div className="relative mt-1.5">
                    <Building2 className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                    <input
                      id="setup-council"
                      type="text"
                      required
                      value={councilName}
                      onChange={(e) => setCouncilName(e.target.value)}
                      placeholder="e.g. North Harbor Local Council"
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none focus:ring-2 focus:ring-[#0F9D8A]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-fullname"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Administrator Full Name
                  </label>
                  <div className="relative mt-1.5">
                    <UserIcon className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                    <input
                      id="setup-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Ahmed Moosa"
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none focus:ring-2 focus:ring-[#0F9D8A]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="setup-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Official Email Address
                  </label>
                  <div className="relative mt-1.5">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                    <input
                      id="setup-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@council.gov.local"
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none focus:ring-2 focus:ring-[#0F9D8A]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="setup-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Password (min 8 chars)
                    </label>
                    <div className="relative mt-1.5">
                      <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                      <input
                        id="setup-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-9 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none focus:ring-2 focus:ring-[#0F9D8A]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" strokeWidth={1.75} /> : <Eye className="h-4 w-4" strokeWidth={1.75} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="setup-confirm"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Confirm Password
                    </label>
                    <input
                      id="setup-confirm"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none focus:ring-2 focus:ring-[#0F9D8A]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="mt-2 w-full rounded-lg bg-[#0F2A4A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#163861] disabled:opacity-60"
                >
                  {submitting ? 'Initializing Council System...' : 'Initialize & Sign In as Admin'}
                </button>
              </form>

              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs font-medium text-slate-400">or</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <GoogleMark />
                Initialize with Google Account
              </button>
            </div>
          ) : mode === 'forgot' ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                  setResetSent(false);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F9D8A] hover:text-[#0D8777]"
              >
                <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
                Back to Sign In
              </button>

              <h3 className="mt-4 text-2xl font-semibold text-slate-900 dark:text-slate-100">
                Reset Password
              </h3>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                Enter your registered staff email address to receive a password reset link.
              </p>

              {resetSent && (
                <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
                  <p>
                    If an account exists for <strong>{email}</strong>, a password reset email has
                    been dispatched.
                  </p>
                </div>
              )}

              <form onSubmit={handleForgotPassword} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="reset-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Official Email Address
                  </label>
                  <div className="relative mt-1.5">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                    <input
                      id="reset-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@council.gov.local"
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none focus:ring-2 focus:ring-[#0F9D8A]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-[#0F2A4A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#163861] disabled:opacity-60"
                >
                  {submitting ? 'Sending Reset Link...' : 'Send Password Reset Link'}
                </button>
              </form>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
              {!appConfig.initialized && (
                <div className="mb-6 flex rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setErrorMsg(null);
                    }}
                    className="flex-1 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2A4A] shadow-xs dark:bg-slate-900 dark:text-teal-300"
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('first_setup');
                      setErrorMsg(null);
                    }}
                    className="flex-1 rounded-md px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
                  >
                    First-Time Admin Setup
                  </button>
                </div>
              )}

              <h3 className="text-2xl font-semibold text-slate-900 dark:text-slate-100">
                Sign in to your account
              </h3>
              <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                Enter your official council credentials to access the inventory workspace.
              </p>

              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                  >
                    Email Address
                  </label>
                  <div className="relative mt-1.5">
                    <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                    <input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@council.gov.local"
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none focus:ring-2 focus:ring-[#0F9D8A]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setErrorMsg(null);
                      }}
                      className="text-xs font-medium text-[#0F9D8A] hover:text-[#0D8777]"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative mt-1.5">
                    <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-10 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none focus:ring-2 focus:ring-[#0F9D8A]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" strokeWidth={1.75} />
                      ) : (
                        <Eye className="h-4 w-4" strokeWidth={1.75} />
                      )}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || lockRemainingMs > 0}
                  className="mt-2 w-full rounded-lg bg-[#0F2A4A] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#163861] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {lockRemainingMs > 0
                    ? `Account Locked (${formatCountdown(lockRemainingMs)})`
                    : submitting
                      ? 'Signing In...'
                      : 'Sign In'}
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs font-medium text-slate-400">or continue with</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={handleGoogleSignIn}
                className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <GoogleMark />
                Sign In with Google
              </button>
            </div>
          )}
        </div>

        <footer className="mx-auto flex w-full max-w-md items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>CivicStore {APP_VERSION}</span>
          <span>Authorised users only</span>
        </footer>
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}
