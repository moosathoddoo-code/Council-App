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
  PackageCheck,
  FileCheck2,
  Terminal,
  Languages,
  Globe,
  Phone,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useTheme } from '@/src/context/ThemeContext';
import { useToast } from '@/src/context/ToastContext';
import { useLanguage } from '@/src/context/LanguageContext';
import { THODDOO_IDENTITY } from '@/src/i18n/translations';
import { CouncilEmblem } from '@/src/components/common/CouncilEmblem';
import { FIREBASE_PROJECT_ID } from '@/src/firebase/client';
import firebaseConfig from '@/firebase-applet-config.json';
import thoddooIslandBackdrop from '@/src/assets/images/thoddoo_island_backdrop_1796549703599.jpg';

type AuthPanelMode = 'login' | 'forgot' | 'provisioning_help';

const APP_VERSION = 'v2.1.0';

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
    sendPasswordReset,
    logout,
    getLockoutRemainingMs,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const { language, toggleLanguage, t } = useLanguage();

  const [mode, setMode] = useState<AuthPanelMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resetSent, setResetSent] = useState(false);
  const [showProviderGuide, setShowProviderGuide] = useState(false);
  const [lockRemainingMs, setLockRemainingMs] = useState(0);

  const googleSsoConfigured = Boolean(
    (firebaseConfig as { oAuthClientId?: string }).oAuthClientId
  );

  useEffect(() => {
    if (!configLoading && appConfig.initialized && mode === 'provisioning_help') {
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
      showToast('Signed in', 'success', 'Welcome to the AA. Thoddoo Council inventory workspace.');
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
      await signInWithGoogle();
      showToast('Signed in', 'success', 'Welcome to the AA. Thoddoo Council inventory workspace.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in with Google.');
    } finally {
      setSubmitting(false);
    }
  };

  const providerUrl = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/providers`;
  const displayCouncilName = appConfig.councilName || THODDOO_IDENTITY.englishName;
  const displayEmail = appConfig.contactEmail || THODDOO_IDENTITY.email;
  const displayPhone = appConfig.contactPhone || THODDOO_IDENTITY.phone;
  const displayAddress = appConfig.address || THODDOO_IDENTITY.address;

  return (
    <div className="flex min-h-screen flex-col bg-[#F4F7FB] text-[#263449] dark:bg-slate-950 dark:text-slate-100 lg:flex-row">
      {/* Left 54%: Thoddoo Council Official Identity Panel */}
      <div className="relative flex flex-col justify-between overflow-hidden bg-[#17294B] px-8 py-10 text-white lg:w-[54%] lg:px-14 lg:py-12">
        {/* Subtle Thoddoo Island Aerial Backdrop + Deep Navy Scrim */}
        <img
          src={thoddooIslandBackdrop}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#17294B]/95 via-[#17294B]/90 to-[#20385F]/95"
        />

        {/* Top Council Emblem & Bilingual Name */}
        <div className="relative z-10 flex items-center gap-4">
          <CouncilEmblem
            logoDataUrl={appConfig.logoDataUrl}
            councilName={displayCouncilName}
            size="lg"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#009C91]">
              {t('login.portalTag')}
            </p>
            <h1 className="mt-0.5 text-xl font-semibold tracking-tight text-white sm:text-2xl">
              {displayCouncilName}
            </h1>
            <p className="font-thaana mt-0.5 text-sm font-medium text-slate-200" dir="rtl">
              {THODDOO_IDENTITY.dhivehiName}
            </p>
          </div>
        </div>

        {/* Center Narrative & Core Governance Pillars */}
        <div className="relative z-10 my-10 max-w-xl lg:my-0">
          <div className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-slate-100">
            <span className="h-1.5 w-1.5 rounded-full bg-[#009C91]" />
            {THODDOO_IDENTITY.website}
          </div>

          <h2 className="mt-5 text-balance text-2xl font-semibold leading-snug tracking-tight text-white sm:text-3xl lg:text-4xl">
            {t('login.systemHeading')}
          </h2>
          <p className="mt-3.5 text-sm leading-relaxed text-slate-300 sm:text-base">
            {t('login.systemDesc')}
          </p>

          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-white/12 bg-[#20385F]/75 p-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#009C91]/20 text-[#5EEAD4]">
                <PackageCheck className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <p className="mt-3 text-sm font-semibold text-white">
                {t('login.highlight1Title')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {t('login.highlight1Desc')}
              </p>
            </div>

            <div className="rounded-xl border border-white/12 bg-[#20385F]/75 p-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#009C91]/20 text-[#5EEAD4]">
                <FileCheck2 className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <p className="mt-3 text-sm font-semibold text-white">
                {t('login.highlight2Title')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {t('login.highlight2Desc')}
              </p>
            </div>

            <div className="rounded-xl border border-white/12 bg-[#20385F]/75 p-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#009C91]/20 text-[#5EEAD4]">
                <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <p className="mt-3 text-sm font-semibold text-white">
                {t('login.highlight3Title')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {t('login.highlight3Desc')}
              </p>
            </div>
          </div>
        </div>

        {/* Bottom Official Address & Website Strip */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/15 pt-5 text-xs text-slate-300">
          <div className="space-y-0.5">
            <p className="font-medium text-white">
              {language === 'dv' ? THODDOO_IDENTITY.addressDv : displayAddress}
            </p>
            <p className="ltr-preserve flex flex-wrap items-center gap-3 text-[11px] text-slate-300">
              <span>{displayEmail}</span>
              <span className="inline-flex items-center gap-1">
                <Phone className="h-3 w-3 text-[#009C91]" strokeWidth={1.75} />
                {displayPhone}
              </span>
            </p>
          </div>
          <a
            href={THODDOO_IDENTITY.websiteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ltr-preserve inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10"
          >
            <Globe className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
            {THODDOO_IDENTITY.website}
          </a>
        </div>
      </div>

      {/* Right 46%: Clean White Login Card */}
      <div className="relative flex flex-1 flex-col justify-between px-6 py-8 sm:px-10 lg:w-[46%] lg:px-14">
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={toggleLanguage}
            aria-label="Switch language"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#263449] shadow-xs hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Languages className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
            {language === 'en' ? t('lang.switchToDv') : t('lang.switchToEn')}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#263449] shadow-xs hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? (
              <>
                <Sun className="h-3.5 w-3.5 text-amber-400" strokeWidth={1.75} />
                {t('common.lightMode')}
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5 text-[#718096]" strokeWidth={1.75} />
                {t('common.darkMode')}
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
                  'Your authentication succeeded, but no active council staff profile was found for this account.'}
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
                  className="rounded-lg bg-[#17294B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
                >
                  {submitting ? 'Verifying...' : 'Retry Access Check'}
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
                  <p className="ltr-preserve mt-1 font-mono text-xs font-semibold text-red-700 dark:text-red-300">
                    Lockout timer: {formatCountdown(lockRemainingMs)}
                  </p>
                )}
              </div>
            </div>
          )}

          {showProviderGuide && (
            <div className="mb-6 rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-sm text-[#263449] dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-slate-200">
              <p className="font-semibold text-[#17294B] dark:text-teal-300">
                Action Required: Enable Email/Password Sign-In
              </p>
              <ol className="mt-2 list-decimal space-y-1 ps-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                <li>Open your Firebase Authentication Sign-in Providers console.</li>
                <li>Click <strong>Email/Password</strong>, toggle <strong>Enable</strong> on, and click <strong>Save</strong>.</li>
                <li>Return here and submit the form again.</li>
              </ol>
              <a
                href={providerUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[#009C91] underline underline-offset-2 hover:text-[#008279]"
              >
                Open Firebase Authentication Providers
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
              </a>
            </div>
          )}

          {configLoading ? (
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-8 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="h-6 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
              <div className="h-4 w-64 animate-pulse rounded bg-slate-100 dark:bg-slate-800/60" />
              <div className="h-10 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60" />
              <div className="h-10 w-full animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800/60" />
            </div>
          ) : mode === 'provisioning_help' ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#009C91] hover:text-[#008279]"
              >
                <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" strokeWidth={1.75} />
                {t('login.backToLogin')}
              </button>

              <div className="mt-4 flex items-center gap-2 text-[#17294B] dark:text-teal-300">
                <Terminal className="h-4 w-4" strokeWidth={1.75} />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Trusted Initial Setup
                </span>
              </div>
              <h3 className="mt-2 text-xl font-semibold text-[#17294B] dark:text-slate-100">
                Server-Side Administrator Provisioning
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#718096] dark:text-slate-400">
                For security, public first-administrator self-registration in the browser is
                disabled. The founding System Administrator must be provisioned via a trusted
                server-side process:
              </p>
              <ol className="mt-4 list-decimal space-y-2.5 ps-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                <li>
                  <strong>Option A (Admin CLI Script):</strong> Run{' '}
                  <code className="ltr-preserve rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-slate-800">
                    node scripts/provision-admin.mjs
                  </code>{' '}
                  using a Firebase Admin service account to create the administrator account, set
                  the{' '}
                  <code className="ltr-preserve rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-slate-800">
                    role: administrator
                  </code>{' '}
                  custom claim, and lock{' '}
                  <code className="ltr-preserve rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-slate-800">
                    system/bootstrap
                  </code>
                  .
                </li>
                <li>
                  <strong>Option B (Cloud Function):</strong> Deploy the{' '}
                  <code className="ltr-preserve rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-slate-800">
                    bootstrapInitialAdmin
                  </code>{' '}
                  function with a secret bootstrap token and invoke it once.
                </li>
                <li>Return here and sign in with your provisioned Administrator credentials.</li>
              </ol>
            </div>
          ) : mode === 'forgot' ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setErrorMsg(null);
                  setResetSent(false);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#009C91] hover:text-[#008279]"
              >
                <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" strokeWidth={1.75} />
                {t('login.backToLogin')}
              </button>

              <h3 className="mt-4 text-2xl font-semibold text-[#17294B] dark:text-slate-100">
                {t('login.resetTitle')}
              </h3>
              <p className="mt-1.5 text-sm text-[#718096] dark:text-slate-400">
                {t('login.resetDesc')}
              </p>

              {resetSent && (
                <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" strokeWidth={1.75} />
                  <p>
                    If an account exists for <strong className="ltr-preserve">{email}</strong>, a password reset email has
                    been dispatched.
                  </p>
                </div>
              )}

              <form onSubmit={handleForgotPassword} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="reset-email"
                    className="block text-xs font-semibold text-[#263449] dark:text-slate-300"
                  >
                    {t('login.emailLabel')}
                  </label>
                  <div className="relative mt-1.5">
                    <Mail className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                    <input
                      id="reset-email"
                      type="email"
                      required
                      dir="ltr"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="staff@thoddoo.gov.mv"
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 ps-9 pe-3 text-sm text-[#263449] focus:border-[#009C91] focus:outline-none focus:ring-2 focus:ring-[#009C91]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-lg bg-[#17294B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
                >
                  {submitting ? t('login.sendingReset') : t('login.sendReset')}
                </button>
              </form>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:p-8">
              {!appConfig.initialized && (
                <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                  <p className="font-semibold">Workspace Initialization Pending</p>
                  <p className="mt-1 leading-relaxed">
                    First administrator setup is restricted to server-side provisioning to prevent
                    unauthorized account claims.
                  </p>
                  <button
                    type="button"
                    onClick={() => setMode('provisioning_help')}
                    className="mt-2 font-semibold text-[#17294B] underline underline-offset-2 dark:text-teal-300"
                  >
                    View Administrator Provisioning Instructions
                  </button>
                </div>
              )}

              <div className="mb-5 flex items-center gap-3">
                <CouncilEmblem
                  logoDataUrl={appConfig.logoDataUrl}
                  councilName={displayCouncilName}
                  variant="light"
                  size="sm"
                />
                <div>
                  <h3 className="text-xl font-semibold text-[#17294B] dark:text-slate-100 sm:text-2xl">
                    {t('login.cardTitle')}
                  </h3>
                  <p className="text-xs text-[#718096] dark:text-slate-400">
                    {t('login.cardSubtitle')}
                  </p>
                </div>
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold text-[#263449] dark:text-slate-300"
                  >
                    {t('login.emailLabel')}
                  </label>
                  <div className="relative mt-1.5">
                    <Mail className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                    <input
                      id="login-email"
                      type="email"
                      required
                      dir="ltr"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="staff@thoddoo.gov.mv"
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 ps-9 pe-3 text-sm text-[#263449] focus:border-[#009C91] focus:outline-none focus:ring-2 focus:ring-[#009C91]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="login-password"
                      className="block text-xs font-semibold text-[#263449] dark:text-slate-300"
                    >
                      {t('login.passwordLabel')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot');
                        setErrorMsg(null);
                      }}
                      className="text-xs font-medium text-[#009C91] hover:text-[#008279]"
                    >
                      {t('login.forgotPassword')}
                    </button>
                  </div>
                  <div className="relative mt-1.5">
                    <Lock className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-slate-400" strokeWidth={1.75} />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      dir="ltr"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={t('login.passwordPlaceholder')}
                      className="w-full rounded-lg border border-slate-200 bg-white py-2.5 ps-9 pe-10 text-sm text-[#263449] focus:border-[#009C91] focus:outline-none focus:ring-2 focus:ring-[#009C91]/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute end-3 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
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
                  className="mt-2 w-full rounded-lg bg-[#17294B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#20385F] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {lockRemainingMs > 0
                    ? `Account Locked (${formatCountdown(lockRemainingMs)})`
                    : submitting
                      ? t('login.signingIn')
                      : t('login.signInButton')}
                </button>
              </form>

              {googleSsoConfigured && (
                <>
                  <div className="my-5 flex items-center gap-3">
                    <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                    <span className="text-xs font-medium text-[#718096]">
                      {t('login.orContinue')}
                    </span>
                    <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                  </div>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleGoogleSignIn}
                    className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-[#263449] hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <GoogleMark />
                    {t('login.googleSignIn')}
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <footer className="mx-auto flex w-full max-w-md flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs text-[#718096] dark:border-slate-800 dark:text-slate-400">
          <span className="ltr-preserve">
            {displayCouncilName} · {APP_VERSION}
          </span>
          <span>{t('login.authorizedOnly')}</span>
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
