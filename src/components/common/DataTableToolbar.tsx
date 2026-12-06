import React, { useEffect, useRef, useState } from 'react';
import { Columns3, Download, Search, X } from 'lucide-react';
import { useLanguage } from '@/src/context/LanguageContext';

export interface FilterChipOption {
  id: string;
  label: string;
  count?: number;
}

export interface TableColumnOption {
  key: string;
  label: string;
  visible: boolean;
}

interface DataTableToolbarProps {
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  filterChips?: FilterChipOption[];
  activeFilter?: string;
  onFilterChange?: (id: string) => void;
  columns?: TableColumnOption[];
  onToggleColumn?: (key: string) => void;
  onExport?: (format: 'csv' | 'xlsx') => void;
  extraControls?: React.ReactNode;
}

export function DataTableToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder = 'Search records...',
  filterChips,
  activeFilter,
  onFilterChange,
  columns,
  onToggleColumn,
  onExport,
  extraControls,
}: DataTableToolbarProps) {
  const { t } = useLanguage();
  const [colsOpen, setColsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const colsRef = useRef<HTMLDivElement>(null);
  const exportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (colsRef.current && !colsRef.current.contains(e.target as Node)) {
        setColsOpen(false);
      }
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  return (
    <div className="space-y-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative min-w-0 flex-1 lg:max-w-sm">
          <Search
            className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-lg border border-slate-200 bg-white py-2 ps-9 pe-8 text-sm text-[#263449] placeholder:text-[#718096] focus:border-[#009C91] focus:outline-none focus:ring-2 focus:ring-[#009C91]/20 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute end-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-700"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {extraControls}

          {columns && columns.length > 0 && onToggleColumn && (
            <div ref={colsRef} className="relative">
              <button
                type="button"
                onClick={() => setColsOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#263449] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Columns3 className="h-3.5 w-3.5 text-[#718096]" strokeWidth={1.75} />
                {t('common.columns')}
              </button>
              {colsOpen && (
                <div className="absolute end-0 z-30 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Visible Columns
                  </p>
                  <div className="mt-1 max-h-60 space-y-0.5 overflow-y-auto">
                    {columns.map((col) => (
                      <label
                        key={col.key}
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-[#263449] hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        <input
                          type="checkbox"
                          checked={col.visible}
                          onChange={() => onToggleColumn(col.key)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-[#009C91] focus:ring-[#009C91]"
                        />
                        <span className="truncate">{col.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {onExport && (
            <div ref={exportRef} className="relative">
              <button
                type="button"
                onClick={() => setExportOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#263449] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <Download className="h-3.5 w-3.5 text-[#718096]" strokeWidth={1.75} />
                {t('common.export')}
              </button>
              {exportOpen && (
                <div className="absolute end-0 z-30 mt-1.5 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                  <button
                    type="button"
                    onClick={() => {
                      onExport('csv');
                      setExportOpen(false);
                    }}
                    className="flex w-full items-center rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[#263449] hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Export as CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onExport('xlsx');
                      setExportOpen(false);
                    }}
                    className="flex w-full items-center rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[#263449] hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    Export as Excel (.xlsx)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {filterChips && filterChips.length > 0 && onFilterChange && (
        <div className="flex flex-wrap items-center gap-1.5">
          {filterChips.map((chip) => {
            const isActive = activeFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => onFilterChange(chip.id)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                  isActive
                    ? 'border-[#17294B] bg-[#17294B] text-white dark:border-[#009C91] dark:bg-[#009C91] dark:text-white'
                    : 'border-slate-200 bg-[#F4F7FB] text-[#263449] hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span>{chip.label}</span>
                {typeof chip.count === 'number' && (
                  <span
                    className={`tabular-nums rounded px-1 py-0.2 text-[11px] ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200/80 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {chip.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
