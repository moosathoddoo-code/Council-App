import React from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Archive } from 'lucide-react';
import { useLanguage } from '@/src/context/LanguageContext';
import type { StockStatus } from '@/src/utils/dateFormat';

interface StatusBadgeProps {
  status: StockStatus | 'archived';
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const { t } = useLanguage();

  if (status === 'archived') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
        <Archive className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
        {t('status.archived')}
      </span>
    );
  }

  if (status === 'out_of_stock') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300">
        <XCircle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
        {t('status.outOfStock')}
      </span>
    );
  }

  if (status === 'low_stock') {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300">
        <AlertTriangle className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
        {t('status.lowStock')}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300">
      <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
      {t('status.inStock')}
    </span>
  );
}

export type StatusPillTone = 'success' | 'warning' | 'danger' | 'neutral' | 'teal';

export function StatusPill({
  label,
  tone = 'neutral',
  icon,
}: {
  label: string;
  tone?: StatusPillTone;
  icon?: React.ReactNode;
}) {
  const toneClasses =
    tone === 'success'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300'
      : tone === 'teal'
        ? 'border-teal-200 bg-teal-50 text-[#008279] dark:border-teal-900/60 dark:bg-teal-950/60 dark:text-teal-300'
        : tone === 'warning'
          ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300'
          : tone === 'danger'
            ? 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-300'
            : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300';

  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneClasses}`}
    >
      {icon}
      {label}
    </span>
  );
}
