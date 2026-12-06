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
import {
  deleteStorageObjectSafe,
  resolveDocumentUrl,
  uploadCouncilFile,
  validateUploadFile,
} from '@/src/firebase/storageService';
import { DEFAULT_ROLES } from '@/src/config/defaultRoles';
import { SAMPLE_ROLE_USERS } from '@/src/config/sampleData';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import {
  exportRowsToFile,
  formatCurrency,
  formatDateTime,
  isDateWithinRange,
} from '@/src/utils/dateFormat';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { StatusPill } from '@/src/components/common/StatusBadge';
import type { AuditLog, DateFormatOption } from '@/src/types/inventory';

interface SettingsAndAuditViewProps {
  mode?: 'settings' | 'audit';
  samplePresent?: boolean;
}

const TIMEZONE_OPTIONS = [
  { id: 'Indian/Maldives', label: 'Indian/Maldives (UTC+5 — Male)' },
  { id: 'Asia/Colombo', label: 'Asia/Colombo (UTC+5:30)' },
  { id: 'Asia/Dubai', label: 'Asia/Dubai (UTC+4)' },
  { id: 'Asia/Singapore', label: 'Asia/Singapore (UTC+8)' },
  { id: 'UTC', label: 'UTC (Coordinated Universal Time)' },
];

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
  const [address, setAddress] = useState(appConfig.address || '');
  const [contactEmail, setContactEmail] = useState(appConfig.contactEmail || '');
  const [contactPhone, setContactPhone] = useState(appConfig.contactPhone || '');
  const [logoDataUrl, setLogoDataUrl] = useState(appConfig.logoDataUrl || '');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreviewLocal, setLogoPreviewLocal] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState(appConfig.currencySymbol || 'MVR');
  const [currencyPosition, setCurrencyPosition] = useState<'before' | 'after'>(
    appConfig.currencyPosition === 'after' ? 'after' : 'before'
  );
  const [dateFormat, setDateFormat] = useState<DateFormatOption>(
    appConfig.dateFormat || 'DD MMM YYYY'
  );
  const [timeZone, setTimeZone] = useState(appConfig.timeZone || 'Indian/Maldives');
  const [highValueThreshold, setHighValueThreshold] = useState(
    String(appConfig.highValueThreshold ?? 5000)
  );
  const [lowStockAlertDays, setLowStockAlertDays] = useState(
    String(appConfig.lowStockAlertDays ?? 30)
  );
  const [requireDeptApproval, setRequireDeptApproval] = useState(
    appConfig.approvalWorkflow?.requireDepartmentApproval ?? true
  );
  const [requireExecHighValue, setRequireExecHighValue] = useState(
    appConfig.approvalWorkflow?.requireExecutiveForHighValue ?? true
  );
  const [savingSettings, setSavingSettings] = useState(false);

  // Sample Data Manager state
  const [samplePassword, setSamplePassword] = useState('CouncilTest!2026');
  const [seeding, setSeeding] = useState(false);
  const [seedSummary, setSeedSummary] = useState<SampleSeedResult | null>(null);

  // Audit logs state
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [logSearch, setLogSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [actorFilter, setActorFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    timestamp: true,
    actor: true,
    module: true,
    action: true,
    reference: true,
    details: true,
  });

  useEffect(() => {
    setCouncilName(appConfig.councilName);
    setCouncilSubtitle(appConfig.councilSubtitle || '');
    setAddress(appConfig.address || '');
    setContactEmail(appConfig.contactEmail || '');
    setContactPhone(appConfig.contactPhone || '');
    setLogoDataUrl(appConfig.logoDataUrl || '');
    setCurrencySymbol(appConfig.currencySymbol || 'MVR');
    setCurrencyPosition(appConfig.currencyPosition === 'after' ? 'after' : 'before');
    setDateFormat(appConfig.dateFormat || 'DD MMM YYYY');
    setTimeZone(appConfig.timeZone || 'Indian/Maldives');
    setHighValueThreshold(String(appConfig.highValueThreshold ?? 5000));
    setLowStockAlertDays(String(appConfig.lowStockAlertDays ?? 30));
    setRequireDeptApproval(appConfig.approvalWorkflow?.requireDepartmentApproval ?? true);
    setRequireExecHighValue(appConfig.approvalWorkflow?.requireExecutiveForHighValue ?? true);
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

  const uniqueActors = useMemo(() => {
    const names = new Set<string>();
    logs.forEach((l) => {
      if (l.actorName) names.add(l.actorName);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [logs]);

  const activeTz = appConfig.timeZone || 'Indian/Maldives';
  const activeDateFmt = appConfig.dateFormat || 'DD MMM YYYY';

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (moduleFilter !== 'all' && l.module !== moduleFilter) return false;
      if (actorFilter !== 'all' && l.actorName !== actorFilter) return false;
      if (fromDate || toDateFilter) {
        if (!isDateWithinRange(l.createdAt, fromDate, toDateFilter, activeTz)) return false;
      }
      if (q) {
        return (
          l.action.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q) ||
          l.actorName.toLowerCase().includes(q) ||
          (l.referenceNo || '').toLowerCase().includes(q) ||
          (l.reason || '').toLowerCase().includes(q) ||
          (l.targetLabel || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [logs, logSearch, moduleFilter, actorFilter, fromDate, toDateFilter, activeTz]);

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
    { key: 'reference', label: 'Reference', visible: visibleColumns.reference },
    { key: 'details', label: 'Details & Changes', visible: visibleColumns.details },
  ];

  const handleToggleColumn = (key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      validateUploadFile(file, { imagesOnly: true });
      setLogoFile(file);
      setLogoPreviewLocal(URL.createObjectURL(file));
    } catch (err) {
      showToast('Logo upload failed', 'error', err instanceof Error ? err.message : undefined);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !canManageSettings) return;
    setSavingSettings(true);
    let uploadedPath: string | undefined;

    try {
      const cleanCurrency = currencySymbol.trim() || 'MVR';
      let nextLogoUrl = logoDataUrl;
      let nextLogoStoragePath = appConfig.logoStoragePath || '';

      if (logoFile) {
        const uploaded = await uploadCouncilFile({
          file: logoFile,
          folder: 'branding',
          recordId: 'council_seal',
          imagesOnly: true,
        });
        uploadedPath = uploaded.storagePath;
        nextLogoUrl = uploaded.downloadUrl;
        nextLogoStoragePath = uploaded.storagePath;
      }

      const payload: Record<string, unknown> = {
        initialized: true,
        councilName: councilName.trim(),
        councilSubtitle: councilSubtitle.trim(),
        address: address.trim(),
        contactEmail: contactEmail.trim(),
        contactPhone: contactPhone.trim(),
        currencySymbol: cleanCurrency,
        currencyPosition,
        dateFormat,
        timeZone,
        highValueThreshold: Math.max(0, Number(highValueThreshold) || 0),
        lowStockAlertDays: Math.min(365, Math.max(1, Number(lowStockAlertDays) || 30)),
        approvalWorkflow: {
          requireDepartmentApproval: requireDeptApproval,
          requireExecutiveForHighValue: requireExecHighValue,
        },
        logoDataUrl: nextLogoUrl,
        ...(nextLogoStoragePath ? { logoStoragePath: nextLogoStoragePath } : {}),
        updatedAt: serverTimestamp(),
      };

      await updateDoc(doc(db, 'appConfig', 'public'), payload);
      setLogoFile(null);
      setLogoPreviewLocal('');

      await recordAuditLog({
        action: 'SYSTEM_SETTINGS_UPDATED',
        module: 'administration',
        targetLabel: councilName.trim(),
        newValues: JSON.stringify({
          currency: cleanCurrency,
          dateFormat,
          timeZone,
          highValueThreshold,
        }),
        details: `Updated council settings (Currency: ${cleanCurrency} [${currencyPosition}], Format: ${dateFormat}, TZ: ${timeZone}).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });
      showToast('Settings saved', 'success', 'Council configuration updated.');
    } catch (err) {
      await deleteStorageObjectSafe(uploadedPath);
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
      Timestamp: formatDateTime(l.createdAt, activeDateFmt, activeTz),
      Actor: l.actorName,
      Role: l.actorRole,
      Module: l.module,
      Action: l.action,
      Reference: l.referenceNo || '',
      Target: l.targetLabel || '',
      Reason: l.reason || '',
      'Previous Values': l.previousValues || '',
      'New Values': l.newValues || '',
      Details: l.details,
    }));
    exportRowsToFile(rows, 'AuditLogs', 'council-audit-logs', format, appConfig.councilName);
    showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} audit log records exported.`);
  };

  const activeLogoSrc =
    logoPreviewLocal ||
    resolveDocumentUrl({
      storageUrl: logoDataUrl.startsWith('http') ? logoDataUrl : undefined,
      legacyDataUrl: logoDataUrl.startsWith('data:') ? logoDataUrl : undefined,
    }) ||
    '';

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
                Configure Maldives local council identity, currency (MVR), timezone (UTC+5), date formatting, and requisition approval rules.
              </p>
            </div>

            <div className="space-y-6 p-6">
              {/* Section 1: Council Branding */}
              <div>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  1. Council Identity, Address &amp; Seal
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

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Council Address (Shown on PDF Reports &amp; Vouchers)
                    </label>
                    <input
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="e.g. Secretariat of the Island Council, Republic of Maldives"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Official Contact Email
                    </label>
                    <input
                      type="email"
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="info@council.gov.mv"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Official Phone
                    </label>
                    <input
                      type="text"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="+960 666-0000"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div className="mt-4">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Official Council Logo (Stored in Firebase Storage)
                  </label>
                  <div className="mt-1.5 flex items-center gap-4">
                    {activeLogoSrc && (
                      <div className="relative h-14 w-14 overflow-hidden rounded-lg border border-slate-200 bg-white p-1 dark:border-slate-700">
                        <img
                          src={activeLogoSrc}
                          alt="Council logo"
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-contain"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setLogoDataUrl('');
                            setLogoFile(null);
                            setLogoPreviewLocal('');
                          }}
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

              {/* Section 2: Regional Format & Currency */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  2. Maldives Regional Formatting &amp; Currency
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
                      Default: MVR (Maldivian Rufiyaa)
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
                        {formatCurrency(1250, currencySymbol || 'MVR', currencyPosition)}
                      </span>
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Date Format
                    </label>
                    <select
                      value={dateFormat}
                      onChange={(e) => setDateFormat(e.target.value as DateFormatOption)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="DD MMM YYYY">04 Dec 2026 (DD MMM YYYY)</option>
                      <option value="DD/MM/YYYY">04/12/2026 (DD/MM/YYYY)</option>
                      <option value="YYYY-MM-DD">2026-12-04 (YYYY-MM-DD)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Time Zone
                    </label>
                    <select
                      value={timeZone}
                      onChange={(e) => setTimeZone(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      {TIMEZONE_OPTIONS.map((tzOpt) => (
                        <option key={tzOpt.id} value={tzOpt.id}>
                          {tzOpt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Section 3: Governance & Approval Workflow */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  3. Governance Limits &amp; Approval Workflow
                </h3>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      High-Value Approval Limit ({currencySymbol || 'MVR'})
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
                      Requisitions above this amount require Council Executive sign-off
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

                  <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                    <input
                      type="checkbox"
                      checked={requireDeptApproval}
                      onChange={(e) => setRequireDeptApproval(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F9D8A]"
                    />
                    <span>
                      <strong className="block text-slate-900 dark:text-slate-100">
                        Require Section / Department Review Step
                      </strong>
                      <span className="text-slate-500">
                        Submitted requests route through section review before executive sign-off.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950">
                    <input
                      type="checkbox"
                      checked={requireExecHighValue}
                      onChange={(e) => setRequireExecHighValue(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F9D8A]"
                    />
                    <span>
                      <strong className="block text-slate-900 dark:text-slate-100">
                        Require Executive Sign-Off on High-Value Requests
                      </strong>
                      <span className="text-slate-500">
                        Enforces executive approval when estimated value exceeds threshold.
                      </span>
                    </span>
                  </label>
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

          {/* Sample Data Tools */}
          <section className="erp-card max-w-4xl p-6">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-50 text-[#0F9D8A] dark:bg-teal-950/60 dark:text-teal-400">
                  <Database className="h-5 w-5" strokeWidth={1.75} />
                </div>
                <div>
                  <h3 className="erp-section-title">Sample Dataset &amp; Role Testing Tools</h3>
                  <p className="erp-caption mt-1">
                    Pre-load 30 realistic council items across 5 categories, 6 months of stock movements, and login accounts for non-admin roles. Records are permanently retained and cannot be deleted.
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
                Append-only record of logins, stock transactions, procurement, stock counts, role updates, and settings changes.
              </p>
            </div>
          </div>

          <DataTableToolbar
            searchValue={logSearch}
            onSearchChange={(val) => {
              setLogSearch(val);
              setPage(1);
            }}
            searchPlaceholder="Search action, reference, actor, target, or details..."
            columns={columns}
            onToggleColumn={handleToggleColumn}
            onExport={handleExportAudit}
            extraControls={
              <div className="flex flex-wrap items-center gap-2">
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
                  <option value="suppliers">Procurement &amp; Suppliers</option>
                  <option value="stockCount">Stock Count &amp; Transfers</option>
                  <option value="administration">Administration</option>
                </select>
                <select
                  value={actorFilter}
                  onChange={(e) => {
                    setActorFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter audit logs by user"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">All Users</option>
                  {uniqueActors.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  aria-label="Audit from date"
                  value={fromDate}
                  onChange={(e) => {
                    setFromDate(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                />
                <input
                  type="date"
                  aria-label="Audit to date"
                  value={toDateFilter}
                  onChange={(e) => {
                    setToDateFilter(e.target.value);
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                />
              </div>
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
                    {visibleColumns.reference && <th className="px-4 py-3">Ref</th>}
                    {visibleColumns.details && <th className="px-6 py-3">Details &amp; Diff</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      {visibleColumns.timestamp && (
                        <td className="whitespace-nowrap px-6 py-3.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatDateTime(log.createdAt, activeDateFmt, activeTz)}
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
                      {visibleColumns.reference && (
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-slate-500">
                          {log.referenceNo || log.targetLabel || '—'}
                        </td>
                      )}
                      {visibleColumns.details && (
                        <td className="px-6 py-3.5 text-slate-600 dark:text-slate-300">
                          <p>{log.details}</p>
                          {(log.previousValues || log.newValues) && (
                            <p className="mt-1 font-mono text-[11px] text-slate-400">
                              {log.previousValues ? `Before: ${log.previousValues} ` : ''}
                              {log.newValues ? `→ After: ${log.newValues}` : ''}
                            </p>
                          )}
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
