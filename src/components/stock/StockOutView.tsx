import React, { useEffect, useMemo, useState } from 'react';
import {
  PackageMinus,
  Plus,
  Trash2,
  Printer,
  AlertCircle,
  CheckCircle2,
  Calendar,
  FileText,
  Eye,
  X,
} from 'lucide-react';
import {
  executeStockOutTransaction,
  generateIdempotencyKey,
  generateMovementReference,
  MAX_VOUCHER_LINES,
} from '@/src/firebase/stockService';
import { useAuth } from '@/src/context/AuthContext';
import { useLanguage } from '@/src/context/LanguageContext';
import { useToast } from '@/src/context/ToastContext';
import {
  exportRowsToFile,
  formatDate,
  isDateWithinRange,
  isLowStockUnderFive,
  toIsoDateLocal,
} from '@/src/utils/dateFormat';
import { ConfirmDialog } from '@/src/components/common/ConfirmDialog';
import { CouncilEmblem } from '@/src/components/common/CouncilEmblem';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { HistoryWindowControls } from '@/src/components/common/QueryWindowBar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { RowActionMenu, type RowActionItem } from '@/src/components/common/RowActionMenu';
import type {
  AppNotification,
  HistoryPaginationState,
  ItemWithCost,
  MasterLookup,
  StockMovement,
  StockRequest,
} from '@/src/types/inventory';

interface StockOutLine {
  key: string;
  itemId: string;
  quantity: string;
}

interface StockOutViewProps {
  items: ItemWithCost[];
  departments: MasterLookup[];
  movements: StockMovement[];
  approvedRequests?: StockRequest[];
  notifications?: AppNotification[];
  loading: boolean;
  movementsWindow?: HistoryPaginationState;
  onViewItem: (itemId: string) => void;
}

export function StockOutView({
  items,
  departments,
  movements,
  approvedRequests = [],
  notifications = [],
  loading,
  movementsWindow,
  onViewItem,
}: StockOutViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();

  const canCreate = hasPermission('stockOut', 'create');
  const canExport = hasPermission('stockOut', 'export');

  const activeItems = useMemo(
    () => items.filter((i) => !i.isArchived).sort((a, b) => a.name.localeCompare(b.name)),
    [items]
  );
  const activeDepartments = useMemo(
    () => departments.filter((d) => d.isActive),
    [departments]
  );
  const issuableRequests = useMemo(
    () =>
      approvedRequests.filter(
        (r) =>
          (r.status === 'approved' ||
            r.status === 'president_approved' ||
            r.status === 'secretary_approved' ||
            r.status === 'partially_issued') &&
          (r.lines?.some((l) => l.issuedQty < l.requestedQty) ?? false)
      ),
    [approvedRequests]
  );

  // Issue form state
  const [effectiveDate, setEffectiveDate] = useState(() => toIsoDateLocal());
  const [referenceNo, setReferenceNo] = useState(() => generateMovementReference('ISS'));
  const [selectedRequestId, setSelectedRequestId] = useState('');
  const [departmentName, setDepartmentName] = useState(
    () => activeDepartments[0]?.name || userProfile?.departmentName || 'Admin'
  );
  const [givenByName, setGivenByName] = useState(() => userProfile?.fullName || '');
  const [recipientName, setRecipientName] = useState('');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<StockOutLine[]>([
    { key: 'out_1', itemId: '', quantity: '1' },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const hasOverStock = useMemo(
    () =>
      lines.some((line) => {
        const selectedItem = activeItems.find((i) => i.id === line.itemId);
        if (!selectedItem) return false;
        const qtyNum = Number(line.quantity || '0');
        return selectedItem.currentQty <= 0 || qtyNum > selectedItem.currentQty;
      }),
    [lines, activeItems]
  );

  useEffect(() => {
    if (userProfile?.fullName && !givenByName) {
      setGivenByName(userProfile.fullName);
    }
  }, [userProfile?.fullName, givenByName]);

  // History filters & pagination
  const [searchTerm, setSearchTerm] = useState('');
  const [deptFilter, setDeptFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    date: true,
    voucher: true,
    item: true,
    department: true,
    takenBy: true,
    givenBy: true,
    issued: true,
    purpose: true,
  });

  // Printable Issue Voucher modal
  const [voucherRef, setVoucherRef] = useState<string | null>(null);

  const stockOutMovements = useMemo(
    () => movements.filter((m) => m.movementType === 'stock_out'),
    [movements]
  );

  const filteredHistory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return stockOutMovements.filter((m) => {
      if (deptFilter !== 'all' && m.departmentName !== deptFilter) return false;
      if (fromDate || toDateFilter) {
        if (!isDateWithinRange(m.effectiveDate || m.createdAt, fromDate, toDateFilter)) {
          return false;
        }
      }
      if (q) {
        const hit =
          m.itemCode.toLowerCase().includes(q) ||
          m.itemName.toLowerCase().includes(q) ||
          (m.referenceNo || '').toLowerCase().includes(q) ||
          (m.departmentName || '').toLowerCase().includes(q) ||
          (m.recipientName || '').toLowerCase().includes(q) ||
          m.performedByName.toLowerCase().includes(q) ||
          m.reason.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [stockOutMovements, deptFilter, fromDate, toDateFilter, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredHistory.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedHistory = useMemo(
    () => filteredHistory.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredHistory, safePage, pageSize]
  );

  const voucherRows = useMemo(() => {
    if (!voucherRef) return [];
    return stockOutMovements.filter((m) => m.referenceNo === voucherRef);
  }, [voucherRef, stockOutMovements]);

  const columns: TableColumnOption[] = [
    { key: 'date', label: 'Issue Date', visible: visibleColumns.date },
    { key: 'voucher', label: 'Voucher No', visible: visibleColumns.voucher },
    { key: 'item', label: 'Item', visible: visibleColumns.item },
    { key: 'department', label: 'Department', visible: visibleColumns.department },
    { key: 'takenBy', label: 'Taken By', visible: visibleColumns.takenBy },
    { key: 'givenBy', label: 'Given By', visible: visibleColumns.givenBy },
    { key: 'issued', label: 'Qty Issued', visible: visibleColumns.issued },
    { key: 'purpose', label: 'Purpose', visible: visibleColumns.purpose },
  ];

  const handleToggleColumn = (key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleLinkRequest = (reqId: string) => {
    setSelectedRequestId(reqId);
    if (!reqId) return;
    const req = issuableRequests.find((r) => r.id === reqId);
    if (!req) return;
    setDepartmentName(req.departmentName);
    setRecipientName(req.requestedByName);
    setReason(`Fulfilling Stock Request ${req.requestNo}`);
    const outstanding = (req.lines ?? [])
      .filter((l) => l.requestedQty - l.issuedQty > 0)
      .slice(0, MAX_VOUCHER_LINES);
    if (outstanding.length > 0) {
      setLines(
        outstanding.map((l, idx) => ({
          key: `req_${Date.now()}_${idx}`,
          itemId: l.itemId,
          quantity: String(l.requestedQty - l.issuedQty),
        }))
      );
    }
  };

  const handleAddLine = () => {
    if (lines.length >= MAX_VOUCHER_LINES) {
      setFormError(
        `A single atomic issue voucher supports up to ${MAX_VOUCHER_LINES} item lines.`
      );
      return;
    }
    setLines((prev) => [
      ...prev,
      {
        key: `out_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        itemId: '',
        quantity: '1',
      },
    ]);
  };

  const handleRemoveLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const handleLineChange = (key: string, patch: Partial<StockOutLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const handleResetForm = () => {
    setFormError(null);
    setSelectedRequestId('');
    setLines([{ key: `out_${Date.now()}`, itemId: '', quantity: '1' }]);
    setRecipientName('');
    setReason('');
    setNotes('');
    setEffectiveDate(toIsoDateLocal());
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!userProfile) return;

    if (!effectiveDate) {
      setFormError('Please select the issue date.');
      return;
    }
    const cleanGivenBy = (givenByName.trim() || userProfile.fullName).slice(0, 100);
    if (cleanGivenBy.length < 2) {
      setFormError('Please enter who is giving (issuing) the stock.');
      return;
    }
    if (!recipientName.trim() || recipientName.trim().length < 2) {
      setFormError('Please enter who is taking (receiving) the stock.');
      return;
    }
    if (!reason.trim() || reason.trim().length < 2) {
      setFormError('Please state the purpose for issuing this stock.');
      return;
    }
    if (lines.some((l) => !l.itemId)) {
      setFormError('Please select an item for every line or remove unused rows.');
      return;
    }
    if (lines.some((l) => !Number.isFinite(Number(l.quantity)) || Number(l.quantity) <= 0)) {
      setFormError('Issued quantity must be greater than zero on every line.');
      return;
    }
    if (hasOverStock) {
      setFormError(t('stock.insufficientWarning'));
      return;
    }
    if (lines.length > MAX_VOUCHER_LINES) {
      setFormError(`Maximum ${MAX_VOUCHER_LINES} item lines per issue voucher.`);
      return;
    }

    setConfirmOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (!userProfile) return;
    const cleanGivenBy = (givenByName.trim() || userProfile.fullName).slice(0, 100);
    const cleanRef = referenceNo.trim() || generateMovementReference('ISS');
    const cleanDept = departmentName.trim() || userProfile.departmentName;

    setSubmitting(true);
    try {
      const res = await executeStockOutTransaction({
        lines: lines.map((l) => ({
          itemId: l.itemId,
          quantity: Number(l.quantity),
        })),
        departmentName: cleanDept,
        givenByName: cleanGivenBy,
        takenByName: recipientName.trim(),
        referenceNo: cleanRef,
        effectiveDate,
        reason: reason.trim(),
        notes: notes.trim() || undefined,
        requestId: selectedRequestId || undefined,
        existingNotifications: notifications,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
        idempotencyKey: generateIdempotencyKey('stock_out'),
      });

      showToast(
        'Stock Issued',
        'success',
        `Issue voucher ${res.referenceNo} created atomically for ${cleanDept}.`
      );

      handleResetForm();
      setReferenceNo(generateMovementReference('ISS'));
      setConfirmOpen(false);
      setVoucherRef(res.referenceNo);
    } catch (err) {
      setConfirmOpen(false);
      setFormError(err instanceof Error ? err.message : 'Unable to issue stock.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    const rows = filteredHistory.map((m) => ({
      'Issue Date': formatDate(
        m.effectiveDate || m.createdAt,
        appConfig.dateFormat,
        appConfig.timeZone
      ),
      'Voucher No': m.referenceNo || '—',
      'Item Code': m.itemCode,
      'Item Name': m.itemName,
      Department: m.departmentName || '—',
      'Taken By (Received By)': m.recipientName || '—',
      'Given By (Issued By)': m.performedByName,
      'Qty Issued': Math.abs(m.quantityChange),
      Unit: m.unitName,
      'Remaining Stock': m.newQty,
      Purpose: m.reason,
    }));
    exportRowsToFile(rows, 'Stock Out', 'stock-out-history', format, appConfig.councilName);
    showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} stock-out records exported.`);
  };

  return (
    <div className="space-y-6">
      {/* Intro Card */}
      <div className="erp-card p-6">
        <h2 className="erp-section-title">Issue Stock &amp; Vouchers</h2>
        <p className="erp-caption mt-1">
          Issue council items atomically to departments and staff. Concurrent over-issuing beyond available stock is blocked, and printable dual-custody vouchers are generated automatically.
        </p>
      </div>

      {/* Issue Stock Form */}
      {canCreate && (
        <section className="erp-card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
              <PackageMinus className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="erp-section-title">New Stock Issue Voucher</h3>
              <p className="erp-caption">
                Record both the issuer (Given By) and the collecting officer (Taken By) alongside the issued items.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="space-y-6 p-6">
              {formError && (
                <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                  <p>{formError}</p>
                </div>
              )}

              {issuableRequests.length > 0 && (
                <div className="rounded-xl border border-teal-200/80 bg-teal-50/40 p-4 dark:border-teal-900/50 dark:bg-teal-950/20">
                  <label className="block text-xs font-semibold text-[#17294B] dark:text-teal-300">
                    Issue Against Approved Stock Request (Optional)
                  </label>
                  <select
                    value={selectedRequestId}
                    onChange={(e) => handleLinkRequest(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">Direct Issue Voucher (Unlinked)</option>
                    {issuableRequests.map((req) => (
                      <option key={req.id} value={req.id}>
                        {req.requestNo} — {req.departmentName} ({req.requestedByName})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Section 1: Voucher & Parties */}
              <div>
                <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  1. Voucher &amp; Custody Details
                </h4>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Issue Date *
                    </label>
                    <div className="relative mt-1.5">
                      <Calendar
                        className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                        strokeWidth={1.75}
                      />
                      <input
                        type="date"
                        required
                        value={effectiveDate}
                        onChange={(e) => setEffectiveDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Recorded as{' '}
                      <span className="font-mono font-medium">
                        {formatDate(effectiveDate, appConfig.dateFormat, appConfig.timeZone)}
                      </span>
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Voucher No. *
                    </label>
                    <input
                      type="text"
                      required
                      value={referenceNo}
                      onChange={(e) => setReferenceNo(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Department / Section *
                    </label>
                    <select
                      required
                      value={departmentName}
                      onChange={(e) => setDepartmentName(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      {activeDepartments.map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                      {!activeDepartments.some((d) => d.name === departmentName) &&
                        departmentName && <option value={departmentName}>{departmentName}</option>}
                    </select>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Given By (Issued By) *
                    </label>
                    <input
                      type="text"
                      required
                      value={givenByName}
                      onChange={(e) => setGivenByName(e.target.value)}
                      placeholder="Name of person issuing the item(s)"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Store keeper / issuer handing over stock
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Taken By (Received By) *
                    </label>
                    <input
                      type="text"
                      required
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      placeholder="Full name of person taking the item(s)"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Staff member collecting the item(s)
                    </p>
                  </div>
                </div>
              </div>

              {/* Section 2: Line Items */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    2. Items to Issue (<span className="tabular-nums">{lines.length}</span> / {MAX_VOUCHER_LINES})
                  </h4>
                  <button
                    type="button"
                    onClick={handleAddLine}
                    disabled={lines.length >= MAX_VOUCHER_LINES}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#17294B] hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Add Line
                  </button>
                </div>

                <div className="space-y-3">
                  {lines.map((line, idx) => {
                    const selectedItem = activeItems.find((i) => i.id === line.itemId);
                    const qtyNum = Number(line.quantity || '0');
                    const overStock = selectedItem ? qtyNum > selectedItem.currentQty : false;
                    const remaining = selectedItem ? selectedItem.currentQty - qtyNum : null;

                    return (
                      <div
                        key={line.key}
                        className={`grid grid-cols-1 gap-3 rounded-xl border p-4 md:grid-cols-12 md:items-end ${
                          overStock
                            ? 'border-red-300 bg-red-50/60 dark:border-red-900/60 dark:bg-red-950/20'
                            : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-950/60'
                        }`}
                      >
                        <div className="md:col-span-6">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Item #{idx + 1} *
                          </label>
                          <select
                            required
                            value={line.itemId}
                            onChange={(e) => handleLineChange(line.key, { itemId: e.target.value })}
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value="">Select inventory item...</option>
                            {activeItems.map((it) => (
                              <option key={it.id} value={it.id} disabled={it.currentQty <= 0}>
                                {it.itemCode} — {it.name} (Available: {it.currentQty} {it.unitName}
                                {it.currentQty < 5 ? ' · <5 Low' : ''})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Qty to Issue *
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={selectedItem ? Math.max(1, selectedItem.currentQty) : undefined}
                            step="1"
                            required
                            value={line.quantity}
                            onChange={(e) => handleLineChange(line.key, { quantity: e.target.value })}
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm tabular-nums text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="pb-2 md:col-span-3">
                          {selectedItem ? (
                            <p
                              className={`text-xs font-medium ${
                                overStock
                                  ? 'text-red-700 dark:text-red-400'
                                  : remaining !== null && isLowStockUnderFive(remaining)
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {overStock
                                ? `Insufficient stock! Max ${selectedItem.currentQty} ${selectedItem.unitName}`
                                : remaining !== null && isLowStockUnderFive(remaining)
                                  ? `${t('stock.resultingBalance')}: ${remaining} ${selectedItem.unitName} (Low < 5)`
                                  : `${t('stock.resultingBalance')}: ${remaining} ${selectedItem.unitName}`}
                            </p>
                          ) : (
                            <p className="text-xs text-slate-400">Select an available item</p>
                          )}
                        </div>

                        <div className="flex items-center justify-end md:col-span-1">
                          <button
                            type="button"
                            onClick={() => handleRemoveLine(line.key)}
                            disabled={lines.length === 1}
                            title="Remove line"
                            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-400 hover:text-red-600 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
                          >
                            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Section 3: Purpose & Notes */}
              <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-5 md:grid-cols-2 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Purpose / Reason *
                  </label>
                  <input
                    type="text"
                    required
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g. Monthly office stationery issue"
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Additional Notes
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional reference or remarks..."
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>
              {hasOverStock && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                  <span>{t('stock.insufficientWarning')}</span>
                </div>
              )}
            </div>

            {/* Sticky Form Footer */}
            <div className="sticky bottom-0 z-10 flex items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/95 px-6 py-4 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
              <button
                type="button"
                onClick={handleResetForm}
                disabled={submitting}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                Clear Form
              </button>
              <button
                type="submit"
                disabled={submitting || hasOverStock}
                className="inline-flex items-center gap-2 rounded-lg bg-[#17294B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                {submitting ? 'Issuing Stock...' : 'Issue Stock & Generate Voucher'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Stock Issue History */}
      <section className="erp-card overflow-hidden">
        <div className="flex flex-col justify-between gap-2 border-b border-slate-200 px-6 py-5 sm:flex-row sm:items-center dark:border-slate-800">
          <div>
            <h3 className="erp-section-title">
              Stock Issuance History (<span className="tabular-nums">{filteredHistory.length}</span>)
            </h3>
            <p className="erp-caption mt-0.5">
              Filter by date range or department, or reprint any stock issue voucher.
            </p>
          </div>
          <HistoryWindowControls windowState={movementsWindow} />
        </div>

        <DataTableToolbar
          searchValue={searchTerm}
          onSearchChange={(val) => {
            setSearchTerm(val);
            setPage(1);
          }}
          searchPlaceholder="Search voucher no, item, taken by, or given by..."
          columns={columns}
          onToggleColumn={handleToggleColumn}
          onExport={canExport ? handleExport : undefined}
          extraControls={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={deptFilter}
                onChange={(e) => {
                  setDeptFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by department"
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Departments</option>
                {activeDepartments.map((d) => (
                  <option key={d.id} value={d.name}>
                    {d.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                aria-label="To date"
                value={toDateFilter}
                onChange={(e) => {
                  setToDateFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              />
              {(fromDate || toDateFilter || deptFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDateFilter('');
                    setDeptFilter('all');
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-[#009C91] hover:bg-slate-50 dark:border-slate-700"
                >
                  Clear filters
                </button>
              )}
            </div>
          }
        />

        <div className="max-h-[560px] overflow-auto">
          {loading ? (
            <div className="space-y-2.5 p-6">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : paginatedHistory.length === 0 ? (
            <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
              No stock issuance records match the selected filters.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                <tr>
                  {visibleColumns.date && <th className="px-4 py-3">Date</th>}
                  {visibleColumns.voucher && <th className="px-4 py-3">Voucher No</th>}
                  {visibleColumns.item && <th className="px-4 py-3">Item</th>}
                  {visibleColumns.department && <th className="px-4 py-3">Department</th>}
                  {visibleColumns.takenBy && <th className="px-4 py-3">Taken By</th>}
                  {visibleColumns.givenBy && <th className="px-4 py-3">Given By</th>}
                  {visibleColumns.issued && <th className="px-4 py-3 text-right">Issued</th>}
                  {visibleColumns.purpose && <th className="px-4 py-3">Purpose</th>}
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedHistory.map((m) => {
                  const rowActions: RowActionItem[] = [
                    {
                      label: 'View Issue Voucher',
                      icon: <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !m.referenceNo,
                      onClick: () => m.referenceNo && setVoucherRef(m.referenceNo),
                    },
                    {
                      label: 'View Item Ledger',
                      icon: <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      onClick: () => onViewItem(m.itemId),
                    },
                  ];
                  return (
                    <tr key={m.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      {visibleColumns.date && (
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatDate(
                            m.effectiveDate || m.createdAt,
                            appConfig.dateFormat,
                            appConfig.timeZone
                          )}
                        </td>
                      )}
                      {visibleColumns.voucher && (
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono font-semibold text-[#17294B] dark:text-teal-400">
                          {m.referenceNo || '—'}
                        </td>
                      )}
                      {visibleColumns.item && (
                        <td className="px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => onViewItem(m.itemId)}
                            className="text-left font-medium text-slate-900 hover:text-[#009C91] hover:underline dark:text-slate-100"
                          >
                            {m.itemName}
                          </button>
                          <p className="font-mono text-[11px] text-slate-400">{m.itemCode}</p>
                        </td>
                      )}
                      {visibleColumns.department && (
                        <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                          {m.departmentName || '—'}
                        </td>
                      )}
                      {visibleColumns.takenBy && (
                        <td className="px-4 py-3.5 font-medium text-slate-800 dark:text-slate-200">
                          {m.recipientName || '—'}
                        </td>
                      )}
                      {visibleColumns.givenBy && (
                        <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                          {m.performedByName}
                        </td>
                      )}
                      {visibleColumns.issued && (
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-red-700 dark:text-red-400">
                          -{Math.abs(m.quantityChange)} {m.unitName}
                        </td>
                      )}
                      {visibleColumns.purpose && (
                        <td className="max-w-xs truncate px-4 py-3.5 text-slate-600 dark:text-slate-300">
                          {m.reason}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <RowActionMenu
                          items={rowActions}
                          ariaLabel={`Actions for ${m.referenceNo || m.itemCode}`}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <PaginationBar
          totalItems={filteredHistory.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </section>

      {/* Printable Stock Issue Voucher Modal */}
      {voucherRef && voucherRows.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="no-print mb-4 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Stock Issue Voucher — {voucherRef}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#20385F]"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {t('stock.printReceipt')}
                </button>
                <button
                  type="button"
                  onClick={() => setVoucherRef(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="space-y-5 text-slate-900 dark:text-slate-100">
              <div className="flex items-center justify-between border-b-2 border-[#17294B] pb-4 dark:border-[#009C91]">
                <div className="flex items-center gap-3">
                  <CouncilEmblem
                    logoDataUrl={appConfig.logoDataUrl}
                    councilName={appConfig.councilName}
                    size="md"
                  />
                  <div>
                    <h3 className="text-base font-semibold">{appConfig.councilName}</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Official Stock Issue Voucher
                    </p>
                  </div>
                </div>
                <div className="text-right text-xs">
                  <p className="font-mono font-semibold text-[#17294B] dark:text-teal-400">
                    {voucherRef}
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    Issue Date:{' '}
                    {formatDate(
                      voucherRows[0].effectiveDate || voucherRows[0].createdAt,
                      appConfig.dateFormat,
                      appConfig.timeZone
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-4">
                <div>
                  <p className="text-slate-500">Issued To Department</p>
                  <p className="mt-0.5 font-semibold">
                    {voucherRows[0].departmentName || 'General'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Taken By (Received By)</p>
                  <p className="mt-0.5 font-semibold">
                    {voucherRows[0].recipientName || 'Department Representative'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Given By (Issued By)</p>
                  <p className="mt-0.5 font-semibold">{voucherRows[0].performedByName}</p>
                </div>
                <div>
                  <p className="text-slate-500">Purpose</p>
                  <p className="mt-0.5 font-semibold">{voucherRows[0].reason}</p>
                </div>
              </div>

              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-slate-300 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Item Description</th>
                    <th className="px-3 py-2">Unit</th>
                    <th className="px-3 py-2 text-right">Qty Issued</th>
                    <th className="px-3 py-2 text-right">Balance After</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {voucherRows.map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2 font-mono">{row.itemCode}</td>
                      <td className="px-3 py-2">{row.itemName}</td>
                      <td className="px-3 py-2">{row.unitName}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                        {Math.abs(row.quantityChange)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{row.newQty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {voucherRows[0].notes && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  <strong>Notes:</strong> {voucherRows[0].notes}
                </p>
              )}

              <div className="grid grid-cols-2 gap-8 pt-10 text-xs">
                <div>
                  <div className="border-t border-slate-400 pt-1.5">
                    <p className="font-semibold">Given By (Issued By)</p>
                    <p className="text-slate-500">{voucherRows[0].performedByName}</p>
                    <p className="mt-2 text-[11px] text-slate-400">Signature &amp; Date</p>
                  </div>
                </div>
                <div>
                  <div className="border-t border-slate-400 pt-1.5">
                    <p className="font-semibold">Taken By (Received By)</p>
                    <p className="text-slate-500">
                      {voucherRows[0].recipientName || 'Department Staff'}
                    </p>
                    <p className="mt-2 text-[11px] text-slate-400">Signature &amp; Date</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmOpen}
        title={t('stock.confirmIssueTitle')}
        message={`Issue ${lines.length} line item(s) to ${departmentName || userProfile?.departmentName || 'Department'} (Taken by: ${recipientName.trim()})?`}
        details={
          <div className="max-h-48 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 text-[11px] text-slate-500 dark:bg-slate-800">
                <tr>
                  <th className="px-2.5 py-1.5">Item</th>
                  <th className="px-2.5 py-1.5 text-end">Issue</th>
                  <th className="px-2.5 py-1.5 text-end">{t('stock.resultingBalance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {lines.map((l) => {
                  const matched = activeItems.find((i) => i.id === l.itemId);
                  const qty = Number(l.quantity || '0');
                  const nextBal = (matched?.currentQty ?? 0) - (Number.isFinite(qty) ? qty : 0);
                  return (
                    <tr key={l.key}>
                      <td className="px-2.5 py-1.5 font-medium text-slate-800 dark:text-slate-200">
                        {matched?.name || l.itemId}
                      </td>
                      <td className="px-2.5 py-1.5 text-end font-mono font-semibold text-red-700 dark:text-red-400">
                        -{qty}
                      </td>
                      <td className="px-2.5 py-1.5 text-end font-mono font-semibold text-[#17294B] dark:text-[#009C91]">
                        {nextBal} {matched?.unitName || ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        }
        confirmLabel="Issue Stock"
        variant="warning"
        busy={submitting}
        onConfirm={handleConfirmSubmit}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
