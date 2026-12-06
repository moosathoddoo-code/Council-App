import React from 'react';
import { ArrowLeft, CheckCircle2, Layers } from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import type { AppRoute } from '@/src/types/inventory';

interface ModuleRoadmapViewProps {
  title: string;
  description: string;
  plannedFeatures: string[];
  onNavigate: (route: AppRoute) => void;
}

export function ModuleRoadmapView({
  title,
  description,
  plannedFeatures,
  onNavigate,
}: ModuleRoadmapViewProps) {
  const { hasPermission } = useAuth();
  const canViewDashboard = hasPermission('dashboard', 'view');

  return (
    <div className="erp-card mx-auto max-w-3xl p-6 sm:p-8">
      <div className="flex items-start gap-4">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[#009C91] dark:bg-teal-950/60 dark:text-teal-400">
          <Layers className="h-5 w-5" strokeWidth={1.75} />
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[#009C91] dark:text-teal-400">
            Role-Authorized Module
          </p>
          <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-slate-100">
            {title}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {description}
          </p>
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-950">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Scheduled Capabilities
        </p>
        <ul className="mt-3 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
          {plannedFeatures.map((feat) => (
            <li key={feat} className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-[#009C91]"
                strokeWidth={1.75}
              />
              <span>{feat}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        {canViewDashboard && (
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F]"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            Back to Dashboard
          </button>
        )}
        <button
          type="button"
          onClick={() => onNavigate('inventory')}
          className={
            canViewDashboard
              ? 'rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
              : 'inline-flex items-center gap-2 rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F]'
          }
        >
          Open Inventory Catalogue
        </button>
      </div>
    </div>
  );
}
