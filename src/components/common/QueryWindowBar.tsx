import React from 'react';
import { CalendarClock, Loader2 } from 'lucide-react';
import { useLanguage } from '@/src/context/LanguageContext';
import type {
  HistoryPaginationState,
  HistoryWindowRange,
  OlderRecordsToggleState,
} from '@/src/types/inventory';

interface HistoryWindowControlsProps {
  windowState?: HistoryPaginationState;
  olderState?: OlderRecordsToggleState;
}

export function HistoryWindowControls({
  windowState,
  olderState,
}: HistoryWindowControlsProps) {
  const { t } = useLanguage();

  if (!windowState && !olderState) return null;

  if (windowState) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          <CalendarClock className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
          <span>{t('window.dataRange')}:</span>
        </span>
        <select
          value={windowState.range}
          onChange={(e) => windowState.onRangeChange(e.target.value as HistoryWindowRange)}
          aria-label={t('window.dataRange')}
          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <option value="90d">{t('window.last90d')}</option>
          <option value="1y">{t('window.last1y')}</option>
          <option value="all">{t('window.allTime')}</option>
        </select>
        {windowState.hasMore && (
          <button
            type="button"
            disabled={windowState.loadingMore}
            onClick={windowState.onLoadMore}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#009C91]/40 bg-teal-50/70 px-3 py-1.5 text-xs font-semibold text-[#007D74] hover:bg-teal-100/70 disabled:opacity-60 dark:border-teal-800 dark:bg-teal-950/40 dark:text-teal-300"
          >
            {windowState.loadingMore && (
              <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.75} />
            )}
            {windowState.loadingMore ? t('window.loadingMore') : t('window.loadMore')}
          </button>
        )}
      </div>
    );
  }

  if (olderState) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          <CalendarClock className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
          <span>
            {olderState.showOlder ? t('window.allDatesLabel') : t('window.last12mLabel')}
          </span>
        </span>
        <button
          type="button"
          onClick={olderState.onToggleShowOlder}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#17294B] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-300 dark:hover:bg-slate-700"
        >
          {olderState.showOlder ? t('window.recentOnly') : t('window.showOlder')}
        </button>
      </div>
    );
  }

  return null;
}
