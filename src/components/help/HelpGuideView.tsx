import React from 'react';
import { HelpCircle, CheckCircle2, ShieldCheck, BookOpen } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { DEFAULT_ROLES, ROLE_HELP_GUIDES, normalizeRoleId } from '@/src/config/defaultRoles';

export function HelpGuideView() {
  const { userProfile, roleDefinition, appConfig } = useAuth();
  if (!userProfile) return null;

  const normalizedRole = normalizeRoleId(userProfile.role);
  const guide = ROLE_HELP_GUIDES[normalizedRole];
  const roleDisplayName =
    roleDefinition?.name ||
    DEFAULT_ROLES.find((r) => r.id === normalizedRole)?.name ||
    userProfile.role;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="erp-card p-6">
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#0F2A4A] text-white">
            <HelpCircle className="h-5 w-5" strokeWidth={1.75} />
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#0F9D8A] dark:text-teal-400">
              {appConfig.councilName} · Staff Reference Guide
            </p>
            <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">
              {roleDisplayName}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {guide.summary}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="erp-card p-6">
          <div className="flex items-center gap-2.5 text-[#0F2A4A] dark:text-teal-400">
            <BookOpen className="h-4 w-4" strokeWidth={1.75} />
            <h3 className="erp-section-title">Your Core Responsibilities</h3>
          </div>
          <ul className="mt-4 space-y-3">
            {guide.responsibilities.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#0F9D8A]"
                  strokeWidth={1.75}
                />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="erp-card p-6">
          <div className="flex items-center gap-2.5 text-[#0F2A4A] dark:text-teal-400">
            <ShieldCheck className="h-4 w-4" strokeWidth={1.75} />
            <h3 className="erp-section-title">Council Rules &amp; Quick Tips</h3>
          </div>
          <ul className="mt-4 space-y-3">
            {guide.quickTips.map((tip) => (
              <li
                key={tip}
                className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300"
              >
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#0F2A4A] dark:text-teal-400"
                  strokeWidth={1.75}
                />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className="erp-card p-6">
        <h3 className="erp-section-title">System Conventions &amp; Security Reminders</h3>
        <div className="mt-4 grid grid-cols-1 gap-4 text-xs leading-relaxed text-slate-600 dark:text-slate-400 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="font-semibold text-slate-900 dark:text-slate-100">Official Date Format</p>
            <p className="mt-1">
              All dates across tables, item ledgers, and printed vouchers follow{' '}
              <span className="font-mono font-semibold">DD MMM YYYY</span> (e.g., 04 Dec 2026).
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="font-semibold text-slate-900 dark:text-slate-100">Automatic Lockout</p>
            <p className="mt-1">
              Five consecutive incorrect password attempts lock the account for 15 minutes.
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
            <p className="font-semibold text-slate-900 dark:text-slate-100">Idle Session Timeout</p>
            <p className="mt-1">
              Sessions expire automatically after 30 minutes of inactivity to protect shared council
              terminals.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
