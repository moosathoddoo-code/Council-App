import React, { useEffect, useMemo, useState } from 'react';
import {
  Database,
  Upload,
  X,
  Save,
  ShieldCheck,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase/client';
import {
  recordAuditLog,
  seedSampleDataset,
  type SampleSeedResult,
} from '@/src/firebase/seedService';
import { DEFAULT_ROLES } from '@/src/config/defaultRoles';
import { SAMPLE_ROLE_USERS } from '@/src/config/sampleData';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import { compressImageToDataUrl } from '@/src/utils/imageCompress';
import {
  exportRowsToFile,
  formatCurrency,
  formatDateTime,
} from '@/src/utils/dateFormat';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { StatusPill } from '@/src/components/common/StatusBadge';
import type { AuditLog } from '@/src/types/inventory';

interface SettingsAndAuditViewProps {
  mode?: 'settings' | 'audit';
  samplePresent?: boolean;
}

export function SettingsAndAuditView({
  mode = 'settings',
  samplePresent = false,
}: SettingsAndAuditViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { showToast } = useToast();

  const canManageSettings = hasPermission('administration', 'manageSettings');
  const canViewAudit = hasPermission('administration', 'viewAuditLogs');

  // Settings form state
  const [councilName, setCouncilName] = useState(appConfig.councilName);
  const [councilSubtitle, setCouncilSubtitle] = useState(appConfig.councilSubtitle || '');
  const [logoDataUrl, setLogoDataUrl] = useState(appConfig.logoDataUrl || '');
  const [currencySymbol, setCurrencySymbol] = useState(appConfig.currencySymbol || '$');
  const [currencyPosition, setCurrencyPosition] = useState<'before' | 'after'>(
    appConfig.currencyPosition === 'after' ? 'after' : 'before'
  );
  const [highValueThreshold, setHighValueThreshold] = useState(
    String(appConfig.highValueThreshold ?? 500)
  );
  const [lowStockAlertDays, setLowStockAlertDays] = useState(
    String(appConfig.lowStockAlertDays ?? 30)
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // Sample Data Manager state (relocated into Settings)
  const [samplePassword, setSamplePassword] = useState('CouncilTest!2026');
  const [seeding, setSeeding] = useState(false);
  const [seedSummary, setSeedSummary] = useState<SampleSeedResult | null>(null);

  // Audit logs state
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [logSearch, setLogSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    timestamp: true,
    actor: true,
    module: true,
    action: true,
    details: true,
  });

  useEffect(() => {
    setCouncilName(appConfig.councilName);
    setCouncilSubtitle(appConfig.councilSubtitle || '');
    setLogoDataUrl(appConfig.logoDataUrl || '');
    setCurrencySymbol(appConfig.currencySymbol || '$');
    setCurrencyPosition(appConfig.currencyPosition === 'after' ? 'after' : 'before');
    setHighValueThreshold(String(appConfig.highValueThreshold ?? 500));
    setLowStockAlertDays(String(appConfig.lowStockAlertDays ?? 30));
  }, [appConfig]);

  useEffect(() => {
    if (!canViewAudit || !userProfile) {
      setLoadingLogs(false);
      return;
    }
    const q = query(collection(db, 'auditLogs'), where('orgId', '==', 'council'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AuditLog);
        list.sort((a, b) => {
          const at = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const bt = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return bt - at;
        });
        setLogs(list);
        setLoadingLogs(false);
      },
      (err) => {
        console.error('Error loading audit logs:', err);
        setLoadingLogs(false);
      }
    );
    return () => unsub();
  }, [canViewAudit, userProfile]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (moduleFilter !== 'all' && l.module !== moduleFilter) return false;
      if (q) {
        return (
          l.action.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q) ||
          l.actorName.toLowerCase().includes(q) ||
          (l.targetLabel || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [logs, logSearch, moduleFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedLogs = useMemo(
    () => filteredLogs.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredLogs, safePage, pageSize]
  );

  const columns: TableColumnOption[] = [
    { key: 'timestamp', label: 'Date & Time', visible: visibleColumns.timestamp },
    { key: 'actor', label: 'User', visible: visibleColumns.actor },
    { key: 'module', label: 'Module', visible: visibleColumns.module },
    { key: 'action', label: 'Action', visible: visibleColumns.action },
    { key: 'details', label: 'Details', visible: visibleColumns.details },
  ];

  const handleToggleColumn = (key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 240, 0.85);
      setLogoDataUrl(dataUrl);
    } catch (err) {
      showToast('Logo upload failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !canManageSettings) return;
    setSavingSettings(true);
    try {
      const cleanCurrency = currencySymbol.trim() || '$';
      const payload: Record<string, unknown> = {
        initialized: true,
        councilName: councilName.trim(),
        councilSubtitle: councilSubtitle.trim(),
        currencySymbol: cleanCurrency,
        currencyPosition,
        highValueThreshold: Math.max(0, Number(highValueThreshold) || 0),
        lowStockAlertDays: Math.min(365, Math.max(1, Number(lowStockAlertDays) || 30)),
        updatedAt: serverTimestamp(),
      };
      if (logoDataUrl) payload.logoDataUrl = logoDataUrl;

      await updateDoc(doc(db, 'appConfig', 'public'), payload);
      await recordAuditLog({
        action: 'SYSTEM_SETTINGS_UPDATED',
        module: 'administration',
        targetLabel: councilName.trim(),
        details: `Updated council settings (Currency: ${cleanCurrency} [${currencyPosition}], High-Value Limit: ${highValueThreshold}).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });
      showToast('Settings saved', 'success', 'Council configuration updated.');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'appConfig/public');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSeedSample = async () => {
    if (!userProfile) return;
    if (samplePassword.length < 8) {
      showToast('Invalid test password', 'error', 'Use at least 8 characters.');
      return;
    }
    setSeeding(true);
    try {
      const result = await seedSampleDataset({
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        samplePassword,
        createAuthUsers: true,
      });
      setSeedSummary(result);
      showToast(
        'Sample data loaded',
        'success',
        `${result.itemsCreated} items and ${result.usersCreated.length} role test accounts created.`
      );
    } catch (err) {
      showToast(
        'Sample seeding error',
        'error',
        err instanceof Error ? err.message : 'Could not load sample data.'
      );
    } finally {
      setSeeding(false);
    }
  };

  const handleExportAudit = (format: 'csv' | 'xlsx') => {
    const rows = filteredLogs.map((l) => ({
      Timestamp: formatDateTime(l.createdAt),
      Actor: l.actorName,
      Role: l.actorRole,
      Module: l.module,
      Action: l.action,
      Target: l.targetLabel || '',
      Details: l.details,
    }));
    exportRowsToFile(rows, 'AuditLogs', 'council-audit-logs', format, appConfig.councilName);
    showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} audit log records exported.`);
  };

  const showSettings = mode === 'settings' && canManageSettings;
  const showAudit = mode === 'audit' && canViewAudit;

  return (
    <div className="space-y-6">
      {showSettings && (
        <>
          {/* Council Settings Form Card */}
          <form onSubmit={handleSaveSettings} className="erp-card max-w-4xl overflow-hidden">
            <div className="border-b border-slate-200 px-6 py-5 dark:border-slate-800">
              <h2 className="erp-section-title">Council Profile &amp; Governance Settings</h2>
              <p className="erp-caption mt-1">
                Configure council identity, currency formatting, approval thresholds, and expiry alerts.
              </p>
            </div>

            <div className="space-y-6 p-6">
              {/* Section 1: Council Branding */}
              <div>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  1. Council Identity &amp; Seal
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Council Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={councilName}
                      onChange={(e) => setCouncilName(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Office Subtitle
                    </label>
                    <input
                      type="text"
                      value={councilSubtitle}
                      onChange={(e) => setCouncilSubtitle(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="mt-4">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Official Council Logo (Optional)
                  </label>
                  <div className="mt-1.5 flex items-center gap-4">
                    {logoDataUrl && (
                      <div className="relative h-14 w-14 overflow-hidden rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700">
                        <img
                          src={logoDataUrl}
                          alt="Council logo"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => setLogoDataUrl('')}
                          aria-label="Clear logo preview"
                          className="absolute right-0.5 top-0.5 rounded bg-slate-900/80 p-0.5 text-white hover:bg-red-600"
                        >
                          <X className="h-3 w-3" strokeWidth={1.75} />
                        </button>
                      </div>
                    )}
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <Upload className="h-4 w-4 text-[#0F9D8A]" strokeWidth={1.75} />
                      Upload Council Seal / Logo
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleLogoUpload}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>

              {/* Section 2: Currency & Thresholds */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  2. Currency &amp; Governance Limits
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Currency Symbol *
                    </label>
                    <input
                      type="text"
                      maxLength={6}
                      required
                      value={currencySymbol}
                      onChange={(e) => setCurrencySymbol(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      e.g. $, MVR, £, €
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Currency Position
                    </label>
                    <select
                      value={currencyPosition}
                      onChange={(e) =>
                        setCurrencyPosition(e.target.value === 'after' ? 'after' : 'before')
                      }
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="before">Before amount</option>
                      <option value="after">After amount</option>
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Preview:{' '}
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                        {formatCurrency(1250, currencySymbol || '$', currencyPosition)}
                      </span>
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      High-Value Approval Limit
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={highValueThreshold}
                      onChange={(e) => setHighValueThreshold(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Requires Council Executive sign-off
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Expiry Alert Window (Days)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      required
                      value={lowStockAlertDays}
                      onChange={(e) => setLowStockAlertDays(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="sticky bottom-0 z-10 flex justify-end border-t border-slate-200 bg-slate-50/95 px-6 py-4 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F2A4A] px-5 py-2 text-sm font-semibold text-white hover:bg-[#163861] disabled:opacity-60"
              >
                <Save className="h-4 w-4" strokeWidth={1.75} />
                {savingSettings ? 'Saving...' : 'Save Council Settings'}
              </button>
            </div>
          </form>

          {/* Sample Data Tools (Moved here from Users) */}
          <section className="erp-card max-w-4xl p-6">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[#0F9D8A] dark:bg-teal-950/60 dark:text-teal-400">
                  <Database className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <div>
                  <h3 className="erp-section-title">Sample Dataset &amp; Role Testing Tools</h3>
                  <p className="erp-caption mt-1">
                    Pre-load 30 realistic council items across 5 categories, 6 months of stock movements, and login accounts for all 5 non-admin roles. Records are permanently retained and cannot be deleted.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {!samplePresent ? (
                  <>
                    <input
                      type="text"
                      value={samplePassword}
                      onChange={(e) => setSamplePassword(e.target.value)}
                      aria-label="Sample accounts password"
                      placeholder="Sample user password"
                      className="w-44 rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <button
                      type="button"
                      disabled={seeding}
                      onClick={handleSeedSample}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#0F2A4A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163861] disabled:opacity-60"
                    >
                      <Database className="h-4 w-4" strokeWidth={1.75} />
                      {seeding ? 'Loading 30 Items & Users...' : 'Pre-Load Sample Data'}
                    </button>
                  </>
                ) : (
                  <StatusPill
                    tone="success"
                    label="Sample Data Active (Permanent Retention)"
                    icon={<ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.75} />}
                  />
                )}
              </div>
            </div>

            {(seedSummary || samplePresent) && (
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Sample Role Credentials (use these emails on the Sign In screen to verify role views):
                </p>
                <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {SAMPLE_ROLE_USERS.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {DEFAULT_ROLES.find((r) => r.id === tpl.role)?.name}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#0F9D8A] dark:text-teal-400">
                        {tpl.email}
                      </p>
                    </div>
                  ))}
                </div>
                {seedSummary && seedSummary.userCreateErrors.length > 0 && (
                  <p className="mt-2.5 text-[11px] text-amber-700 dark:text-amber-400">
                    Note: Some sample Auth accounts already existed in Firebase Auth (
                    {seedSummary.userCreateErrors.length}).
                  </p>
                )}
              </div>
            )}
          </section>
        </>
      )}

      {showAudit && (
        <section className="erp-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5 dark:border-slate-800">
            <div>
              <h2 className="erp-section-title">
                Immutable Security &amp; Operations Audit Log (
                <span className="tabular-nums">{filteredLogs.length}</span>)
              </h2>
              <p className="erp-caption mt-0.5">
                Append-only log of logins, inventory changes, role updates, and system configuration events.
              </p>
            </div>
          </div>

          <DataTableToolbar
            searchValue={logSearch}
            onSearchChange={(val) => {
              setLogSearch(val);
              setPage(1);
            }}
            searchPlaceholder="Search action, actor, target, or details..."
            columns={columns}
            onToggleColumn={handleToggleColumn}
            onExport={handleExportAudit}
            extraControls={
              <select
                value={moduleFilter}
                onChange={(e) => {
                  setModuleFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter audit logs by module"
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Modules</option>
                <option value="auth">Authentication</option>
                <option value="inventory">Inventory</option>
                <option value="stockIn">Stock In</option>
                <option value="stockOut">Stock Out</option>
                <option value="requests">Requests</option>
                <option value="administration">Administration</option>
              </select>
            }
          />

          {loadingLogs ? (
            <div className="space-y-2.5 p-6">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-9 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : paginatedLogs.length === 0 ? (
            <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
              No audit log records match your current filters.
            </p>
          ) : (
            <div className="max-h-[600px] overflow-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    {visibleColumns.timestamp && <th className="px-6 py-3">Date &amp; Time</th>}
                    {visibleColumns.actor && <th className="px-4 py-3">User</th>}
                    {visibleColumns.module && <th className="px-4 py-3">Module</th>}
                    {visibleColumns.action && <th className="px-4 py-3">Action</th>}
                    {visibleColumns.details && <th className="px-6 py-3">Details</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      {visibleColumns.timestamp && (
                        <td className="whitespace-nowrap px-6 py-3.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatDateTime(log.createdAt)}
                        </td>
                      )}
                      {visibleColumns.actor && (
                        <td className="whitespace-nowrap px-4 py-3.5 font-medium text-slate-900 dark:text-slate-100">
                          {log.actorName}
                        </td>
                      )}
                      {visibleColumns.module && (
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <StatusPill tone="neutral" label={log.module} />
                        </td>
                      )}
                      {visibleColumns.action && (
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[11px] font-semibold text-[#0F2A4A] dark:text-teal-400">
                          {log.action}
                        </td>
                      )}
                      {visibleColumns.details && (
                        <td className="px-6 py-3.5 text-slate-600 dark:text-slate-300">
                          {log.details}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <PaginationBar
            totalItems={filteredLogs.length}
            page={safePage}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </section>
      )}
    </div>
  );
}
