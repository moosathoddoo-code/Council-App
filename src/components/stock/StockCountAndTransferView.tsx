import React, { useMemo, useState } from 'react';
import {
  ClipboardCheck,
  ArrowLeftRight,
  Plus,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Eye,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase/client';
import { recordAuditLog } from '@/src/firebase/seedService';
import {
  approveStockCountTransaction,
  executeStockTransferTransaction,
  generateIdempotencyKey,
  generateMovementReference,
  makeEntityId,
  MAX_VOUCHER_LINES,
} from '@/src/firebase/stockService';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import { exportRowsToFile, formatDate, toIsoDateLocal } from '@/src/utils/dateFormat';
import { DataTableToolbar } from '@/src/components/common/DataTableToolbar';
import { HistoryWindowControls } from '@/src/components/common/QueryWindowBar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { RowActionMenu, type RowActionItem } from '@/src/components/common/RowActionMenu';
import { SideDrawer } from '@/src/components/common/SideDrawer';
import { StatusPill, type StatusPillTone } from '@/src/components/common/StatusBadge';
import type {
  HistoryPaginationState,
  ItemWithCost,
  MasterLookup,
  StockCountLine,
  StockCountRecord,
  StockCountStatus,
  StockMovement,
} from '@/src/types/inventory';

interface StockCountAndTransferViewProps {
  items: ItemWithCost[];
  locations: MasterLookup[];
  stockCounts: StockCountRecord[];
  movements: StockMovement[];
  loading: boolean;
  movementsWindow?: HistoryPaginationState;
  onViewItem: (itemId: string) => void;
}

const COUNT_STATUS_META: Record<StockCountStatus, { label: string; tone: StatusPillTone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  pending_approval: { label: 'Pending Approval', tone: 'warning' },
  approved: { label: 'Approved & Posted', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
};

const ADJUSTMENT_REASONS = [
  'Physical Count Variance',
  'Damaged / Unusable Stock',
  'Expired / Spoiled Goods',
  'Found Unrecorded Stock',
  'Measurement / Unit Conversion',
  'Suspected Loss / Shrinkage',
];

function generateCountNo(counts: StockCountRecord[]): string {
  const year = new Date().getFullYear();
  return `CNT-${year}-${String(counts.length + 1).padStart(3, '0')}`;
}

export function StockCountAndTransferView({
  items,
  locations,
  stockCounts,
  movements,
  loading,
  movementsWindow,
  onViewItem,
}: StockCountAndTransferViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { showToast } = useToast();

  const isAdmin = userProfile?.role === 'administrator';
  const canCreate = hasPermission('stockCount', 'create');
  const canApprove = isAdmin || hasPermission('stockCount', 'approve');
  const canExport = hasPermission('stockCount', 'export');

  const dateFmt = appConfig.dateFormat ?? 'DD MMM YYYY';
  const tz = appConfig.timeZone ?? 'Indian/Maldives';

  const [activeTab, setActiveTab] = useState<'counts' | 'transfers'>('counts');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StockCountStatus>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // New Stock Count Drawer
  const [countDrawerOpen, setCountDrawerOpen] = useState(false);
  const [countNo, setCountNo] = useState('');
  const [countDate, setCountDate] = useState(() => toIsoDateLocal(new Date(), tz));
  const [countLocationId, setCountLocationId] = useState('');
  const [countNotes, setCountNotes] = useState('');
  const [countedMap, setCountedMap] = useState<Record<string, string>>({});
  const [reasonMap, setReasonMap] = useState<Record<string, string>>({});
  const [countSaving, setCountSaving] = useState(false);
  const [countError, setCountError] = useState<string | null>(null);

  // Detail & Busy states
  const [detailCount, setDetailCount] = useState<StockCountRecord | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Stock Transfer Form State
  const [transferItemId, setTransferItemId] = useState('');
  const [toLocationId, setToLocationId] = useState('');
  const [transferRefNo, setTransferRefNo] = useState(() => generateMovementReference('TRF'));
  const [transferDate, setTransferDate] = useState(() => toIsoDateLocal(new Date(), tz));
  const [transferReason, setTransferReason] = useState('Storeroom Reorganization');
  const [transferNotes, setTransferNotes] = useState('');
  const [transferIdempotencyKey, setTransferIdempotencyKey] = useState(() =>
    generateIdempotencyKey('transfer')
  );
  const [transferBusy, setTransferBusy] = useState(false);
  const [transferError, setTransferError] = useState<string | null>(null);

  const activeItems = useMemo(
    () => items.filter((i) => !i.isArchived).sort((a, b) => a.name.localeCompare(b.name)),
    [items]
  );

  const locationItems = useMemo(
    () => activeItems.filter((i) => !countLocationId || i.locationId === countLocationId),
    [activeItems, countLocationId]
  );

  const transferMovements = useMemo(
    () => movements.filter((m) => m.movementType === 'transfer'),
    [movements]
  );

  const filteredCounts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return stockCounts
      .filter((c) => {
        if (statusFilter !== 'all' && c.status !== statusFilter) return false;
        if (q) {
          const hit =
            c.countNo.toLowerCase().includes(q) ||
            c.locationName.toLowerCase().includes(q) ||
            c.performedByName.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => b.countDate.localeCompare(a.countDate));
  }, [stockCounts, searchTerm, statusFilter]);

  const filteredTransfers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return transferMovements.filter((m) => {
      if (!q) return true;
      return (
        m.itemName.toLowerCase().includes(q) ||
        m.itemCode.toLowerCase().includes(q) ||
        (m.referenceNo || '').toLowerCase().includes(q) ||
        (m.fromLocationName || '').toLowerCase().includes(q) ||
        (m.toLocationName || '').toLowerCase().includes(q)
      );
    });
  }, [transferMovements, searchTerm]);

  const activeTotal =
    activeTab === 'counts' ? filteredCounts.length : filteredTransfers.length;
  const totalPages = Math.max(1, Math.ceil(activeTotal / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedCounts = useMemo(
    () => filteredCounts.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredCounts, safePage, pageSize]
  );
  const pagedTransfers = useMemo(
    () => filteredTransfers.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredTransfers, safePage, pageSize]
  );

  const openNewCountDrawer = () => {
    const firstLoc = locations[0]?.id || '';
    setCountNo(generateCountNo(stockCounts));
    setCountDate(toIsoDateLocal(new Date(), tz));
    setCountLocationId(firstLoc);
    setCountNotes('');
    setCountError(null);

    const initCounts: Record<string, string> = {};
    const initReasons: Record<string, string> = {};
    for (const it of activeItems.filter((i) => !firstLoc || i.locationId === firstLoc)) {
      initCounts[it.id] = String(it.currentQty);
      initReasons[it.id] = ADJUSTMENT_REASONS[0];
    }
    setCountedMap(initCounts);
    setReasonMap(initReasons);
    setCountDrawerOpen(true);
  };

  const handleSelectCountLocation = (locId: string) => {
    setCountLocationId(locId);
    const nextCounts: Record<string, string> = {};
    const nextReasons: Record<string, string> = {};
    for (const it of activeItems.filter((i) => !locId || i.locationId === locId)) {
      nextCounts[it.id] = String(it.currentQty);
      nextReasons[it.id] = ADJUSTMENT_REASONS[0];
    }
    setCountedMap(nextCounts);
    setReasonMap(nextReasons);
  };

  const handleSaveCount = async (targetStatus: 'draft' | 'pending_approval') => {
    if (!userProfile) return;
    setCountError(null);

    const loc = locations.find((l) => l.id === countLocationId);
    if (!loc) {
      setCountError('Please select a storage location.');
      return;
    }
    if (locationItems.length === 0) {
      setCountError('No active inventory items exist in the selected storage location.');
      return;
    }

    const builtLines: StockCountLine[] = [];
    let varianceCount = 0;
    let totalVarianceUnits = 0;

    for (const it of locationItems) {
      const raw = countedMap[it.id] ?? String(it.currentQty);
      const counted = Number(raw);
      if (!Number.isFinite(counted) || counted < 0) {
        setCountError(`Counted quantity for "${it.name}" must be zero or positive.`);
        return;
      }
      const variance = counted - it.currentQty;
      if (variance !== 0) {
        varianceCount += 1;
        totalVarianceUnits += Math.abs(variance);
        if (!reasonMap[it.id]?.trim()) {
          setCountError(`Please specify a variance reason for "${it.name}".`);
          return;
        }
      }
      builtLines.push({
        itemId: it.id,
        itemCode: it.itemCode,
        itemName: it.name,
        unitName: it.unitName,
        expectedQty: it.currentQty,
        countedQty: counted,
        variance,
        ...(variance !== 0 ? { reason: reasonMap[it.id].trim() } : {}),
      });
    }

    if (varianceCount > MAX_VOUCHER_LINES) {
      setCountError(
        `This count has ${varianceCount} items with variances. For atomic ledger safety, split counts so at most ${MAX_VOUCHER_LINES} items have variances per sheet.`
      );
      return;
    }

    const countId = makeEntityId('cnt');
    const cleanNo = countNo.trim().toUpperCase() || generateCountNo(stockCounts);
    setCountSaving(true);
    try {
      await setDoc(doc(db, 'stockCounts', countId), {
        id: countId,
        countNo: cleanNo.slice(0, 40),
        countDate,
        locationId: loc.id,
        locationName: loc.name,
        status: targetStatus,
        ...(countNotes.trim() ? { notes: countNotes.trim().slice(0, 400) } : {}),
        lines: builtLines,
        totalVarianceUnits,
        performedByUid: userProfile.uid,
        performedByName: userProfile.fullName,
        isSample: false,
        orgId: 'council',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        action:
          targetStatus === 'draft' ? 'STOCK_COUNT_DRAFT_SAVED' : 'STOCK_COUNT_SUBMITTED',
        module: 'stockCount',
        targetId: countId,
        targetLabel: cleanNo,
        referenceNo: cleanNo,
        details: `Recorded physical count ${cleanNo} at ${loc.name} (${builtLines.length} item(s), ${varianceCount} variance(s)).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        targetStatus === 'draft' ? 'Stock Count Draft Saved' : 'Stock Count Submitted',
        'success',
        `${cleanNo} (${loc.name})`
      );
      setCountDrawerOpen(false);
    } catch (err) {
      setCountError(err instanceof Error ? err.message : 'Unable to save stock count.');
    } finally {
      setCountSaving(false);
    }
  };

  const handleApproveCount = async (c: StockCountRecord) => {
    if (!userProfile) return;
    setBusyId(c.id);
    try {
      const res = await approveStockCountTransaction({
        countId: c.id,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
        idempotencyKey: generateIdempotencyKey(`approve_cnt_${c.id}`),
      });
      showToast(
        'Stock Count Approved & Posted',
        'success',
        `${c.countNo}: applied ${res.adjustedCount} atomic inventory adjustment(s).`
      );
    } catch (err) {
      showToast(
        'Approval Blocked',
        'error',
        err instanceof Error ? err.message : 'Unable to approve stock count.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectCount = async (c: StockCountRecord) => {
    if (!userProfile) return;
    setBusyId(c.id);
    try {
      await updateDoc(doc(db, 'stockCounts', c.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        action: 'STOCK_COUNT_REJECTED',
        module: 'stockCount',
        targetId: c.id,
        targetLabel: c.countNo,
        referenceNo: c.countNo,
        details: `Rejected stock count ${c.countNo} (${c.locationName}). No stock quantities were modified.`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });
      showToast('Stock Count Rejected', 'warning', `${c.countNo} marked as rejected.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stockCounts/${c.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const selectedTransferItem = useMemo(
    () => activeItems.find((i) => i.id === transferItemId) ?? null,
    [activeItems, transferItemId]
  );

  const handleSubmitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !selectedTransferItem) return;
    setTransferError(null);
    const destLoc = locations.find((l) => l.id === toLocationId);
    if (!destLoc) {
      setTransferError('Select a destination storage location.');
      return;
    }

    setTransferBusy(true);
    try {
      const res = await executeStockTransferTransaction({
        itemId: selectedTransferItem.id,
        toLocationId: destLoc.id,
        toLocationName: destLoc.name,
        reason: transferReason,
        notes: transferNotes,
        referenceNo: transferRefNo,
        effectiveDate: transferDate,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
        idempotencyKey: transferIdempotencyKey,
      });

      showToast(
        'Location Transfer Recorded',
        'success',
        `${selectedTransferItem.name} moved to ${destLoc.name} (${res.referenceNo}).`
      );
      setTransferItemId('');
      setToLocationId('');
      setTransferNotes('');
      setTransferRefNo(generateMovementReference('TRF'));
      setTransferIdempotencyKey(generateIdempotencyKey('transfer'));
    } catch (err) {
      setTransferError(err instanceof Error ? err.message : 'Unable to complete transfer.');
    } finally {
      setTransferBusy(false);
    }
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    if (activeTab === 'counts') {
      const rows = filteredCounts.map((c) => ({
        'Count No': c.countNo,
        Date: formatDate(c.countDate, dateFmt, tz),
        Location: c.locationName,
        'Items Counted': c.lines.length,
        'Variance Units': c.totalVarianceUnits,
        'Counted By': c.performedByName,
        'Approved By': c.approvedByName || '—',
        Status: COUNT_STATUS_META[c.status]?.label || c.status,
      }));
      exportRowsToFile(rows, 'Stock Counts', 'stock-counts', format, appConfig.councilName);
      showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} stock count sheets exported.`);
    } else {
      const rows = filteredTransfers.map((m) => ({
        Date: formatDate(m.effectiveDate || m.createdAt, dateFmt, tz),
        Reference: m.referenceNo || '—',
        Code: m.itemCode,
        Item: m.itemName,
        'Qty On Hand': m.newQty,
        From: m.fromLocationName || '—',
        To: m.toLocationName || '—',
        'Performed By': m.performedByName,
        Reason: m.reason,
      }));
      exportRowsToFile(rows, 'Stock Transfers', 'stock-transfers', format, appConfig.councilName);
      showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} transfer records exported.`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="erp-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="erp-section-title">Physical Stock Count, Adjustments &amp; Transfers</h2>
            <p className="erp-caption mt-1">
              Conduct location stocktakes with reason-coded variances and atomic manager approvals, or transfer inventory between council storerooms.
            </p>
          </div>
          {canCreate && activeTab === 'counts' && (
            <button
              type="button"
              onClick={openNewCountDrawer}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F]"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
              New Stock Count Sheet
            </button>
          )}
        </div>

        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setActiveTab('counts');
              setPage(1);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === 'counts'
                ? 'bg-[#17294B] text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
            Physical Stock Counts (<span className="tabular-nums">{stockCounts.length}</span>)
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('transfers');
              setPage(1);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === 'transfers'
                ? 'bg-[#17294B] text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            Location Stock Transfers (<span className="tabular-nums">{transferMovements.length}</span>)
          </button>
        </div>
      </div>

      {/* Transfer Form when on Transfers tab */}
      {activeTab === 'transfers' && canCreate && (
        <section className="erp-card p-6">
          <h3 className="erp-section-title">Transfer Item Between Storage Locations</h3>
          <p className="erp-caption mt-0.5">
            Atomically relocates an item to another council storeroom and logs an immutable transfer movement.
          </p>

          <form onSubmit={handleSubmitTransfer} className="mt-4 space-y-4">
            {transferError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                <p>{transferError}</p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Inventory Item *
                </label>
                <select
                  required
                  value={transferItemId}
                  onChange={(e) => {
                    setTransferItemId(e.target.value);
                    setToLocationId('');
                  }}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Select item to transfer...</option>
                  {activeItems.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.itemCode} — {it.name} ({it.locationName} · {it.currentQty} {it.unitName})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Destination Location *
                </label>
                <select
                  required
                  value={toLocationId}
                  onChange={(e) => setToLocationId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Select destination...</option>
                  {locations
                    .filter((l) => l.id !== selectedTransferItem?.locationId)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Transfer Date *
                </label>
                <input
                  type="date"
                  required
                  value={transferDate}
                  onChange={(e) => setTransferDate(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Transfer Ref *
                </label>
                <input
                  type="text"
                  required
                  value={transferRefNo}
                  onChange={(e) => setTransferRefNo(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Reason *
                </label>
                <input
                  type="text"
                  required
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Remarks
                </label>
                <input
                  type="text"
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  placeholder="Optional handling or shelf note..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={transferBusy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
              >
                <ArrowLeftRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                {transferBusy ? 'Transferring...' : 'Execute Stock Transfer'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Records Table */}
      <section className="erp-card overflow-hidden">
        <DataTableToolbar
          searchValue={searchTerm}
          onSearchChange={(val) => {
            setSearchTerm(val);
            setPage(1);
          }}
          searchPlaceholder={
            activeTab === 'counts'
              ? 'Search count number, storeroom, or officer...'
              : 'Search transfer ref, item, or storeroom...'
          }
          onExport={canExport ? handleExport : undefined}
          extraControls={
            activeTab === 'counts' ? (
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | StockCountStatus);
                  setPage(1);
                }}
                aria-label="Filter stock counts by status"
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Count Statuses</option>
                <option value="draft">Draft</option>
                <option value="pending_approval">Pending Approval</option>
                <option value="approved">Approved &amp; Posted</option>
                <option value="rejected">Rejected</option>
              </select>
            ) : (
              <HistoryWindowControls windowState={movementsWindow} />
            )
          }
        />

        <div className="max-h-[560px] overflow-auto">
          {loading ? (
            <div className="space-y-2.5 p-6">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : activeTab === 'counts' ? (
            pagedCounts.length === 0 ? (
              <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No stock count sheets recorded yet. Start a count sheet to audit storeroom balances.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Count No.</th>
                    <th className="px-4 py-3">Count Date</th>
                    <th className="px-4 py-3">Storeroom Location</th>
                    <th className="px-4 py-3 text-right">Items</th>
                    <th className="px-4 py-3 text-right">Variance Units</th>
                    <th className="px-4 py-3">Conducted By</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedCounts.map((c) => {
                    const meta = COUNT_STATUS_META[c.status] || COUNT_STATUS_META.draft;
                    const canDecide =
                      canApprove && (c.status === 'pending_approval' || c.status === 'draft');
                    const rowActions: RowActionItem[] = [
                      {
                        label: 'Inspect Count Lines',
                        icon: <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        onClick: () => setDetailCount(c),
                      },
                      {
                        label: 'Submit for Approval',
                        icon: <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !(c.status === 'draft' && canCreate),
                        onClick: () =>
                          void updateDoc(doc(db, 'stockCounts', c.id), {
                            status: 'pending_approval',
                            updatedAt: serverTimestamp(),
                          }),
                      },
                      {
                        label: 'Approve & Apply Adjustments',
                        icon: <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !canDecide,
                        disabled: busyId === c.id,
                        tone: 'accent',
                        onClick: () => void handleApproveCount(c),
                      },
                      {
                        label: 'Reject Count Sheet',
                        icon: <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !canDecide,
                        disabled: busyId === c.id,
                        tone: 'danger',
                        onClick: () => void handleRejectCount(c),
                      },
                    ];

                    return (
                      <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => setDetailCount(c)}
                            className="font-mono font-semibold text-[#17294B] hover:text-[#009C91] hover:underline dark:text-teal-400"
                          >
                            {c.countNo}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatDate(c.countDate, dateFmt, tz)}
                        </td>
                        <td className="px-4 py-3.5 font-medium text-slate-800 dark:text-slate-200">
                          {c.locationName}
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                          {c.lines.length}
                        </td>
                        <td
                          className={`px-4 py-3.5 text-right font-mono font-semibold tabular-nums ${
                            c.totalVarianceUnits > 0
                              ? 'text-amber-700 dark:text-amber-300'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {c.totalVarianceUnits}
                        </td>
                        <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                          {c.performedByName}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <StatusPill tone={meta.tone} label={meta.label} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <RowActionMenu items={rowActions} ariaLabel={`Actions for ${c.countNo}`} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          ) : pagedTransfers.length === 0 ? (
            <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
              No inter-storeroom transfers recorded yet.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">From Storeroom</th>
                  <th className="px-4 py-3">To Storeroom</th>
                  <th className="px-4 py-3 text-right">Qty Moved</th>
                  <th className="px-4 py-3">Officer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pagedTransfers.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatDate(m.effectiveDate || m.createdAt, dateFmt, tz)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[#17294B] dark:text-teal-400">
                      {m.referenceNo || '—'}
                    </td>
                    <td className="px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => onViewItem(m.itemId)}
                        className="font-medium text-slate-900 hover:text-[#009C91] hover:underline dark:text-slate-100"
                      >
                        {m.itemCode} — {m.itemName}
                      </button>
                    </td>
                    <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                      {m.fromLocationName || '—'}
                    </td>
                    <td className="px-4 py-3.5 font-medium text-emerald-700 dark:text-emerald-400">
                      {m.toLocationName || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                      {m.newQty} {m.unitName}
                    </td>
                    <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                      {m.performedByName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <PaginationBar
          totalItems={activeTotal}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </section>

      {/* New Physical Stock Count Drawer */}
      <SideDrawer
        isOpen={countDrawerOpen}
        onClose={() => setCountDrawerOpen(false)}
        title="New Physical Stock Count"
        subtitle={`Up to ${MAX_VOUCHER_LINES} variance adjustments per sheet are posted atomically upon approval.`}
        size="xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setCountDrawerOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={countSaving}
              onClick={() => void handleSaveCount('draft')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={countSaving}
              onClick={() => void handleSaveCount('pending_approval')}
              className="rounded-lg bg-[#17294B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
            >
              {countSaving ? 'Submitting...' : 'Submit for Manager Approval'}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          {countError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
              <p>{countError}</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Count Sheet No. *
              </label>
              <input
                type="text"
                required
                value={countNo}
                onChange={(e) => setCountNo(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Storeroom Location *
              </label>
              <select
                value={countLocationId}
                onChange={(e) => handleSelectCountLocation(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Count Date *
              </label>
              <input
                type="date"
                required
                value={countDate}
                onChange={(e) => setCountDate(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-800">
                <tr>
                  <th className="px-3 py-2.5">Item</th>
                  <th className="px-3 py-2.5 text-right">Expected</th>
                  <th className="px-3 py-2.5 text-right">Physical Count</th>
                  <th className="px-3 py-2.5 text-right">Variance</th>
                  <th className="px-3 py-2.5">Variance Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {locationItems.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      No active items assigned to this storage location.
                    </td>
                  </tr>
                ) : (
                  locationItems.map((it) => {
                    const counted = Number(countedMap[it.id] ?? it.currentQty);
                    const variance = counted - it.currentQty;
                    return (
                      <tr key={it.id}>
                        <td className="px-3 py-2.5">
                          <span className="font-mono text-slate-500">{it.itemCode}</span> ·{' '}
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {it.name}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {it.currentQty} {it.unitName}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <input
                            type="number"
                            min={0}
                            value={countedMap[it.id] ?? String(it.currentQty)}
                            onChange={(e) =>
                              setCountedMap((prev) => ({ ...prev, [it.id]: e.target.value }))
                            }
                            aria-label={`Physical count for ${it.name}`}
                            className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                          />
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums ${
                            variance === 0
                              ? 'text-slate-400'
                              : variance > 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {variance > 0 ? `+${variance}` : variance}
                        </td>
                        <td className="px-3 py-2.5">
                          {variance !== 0 ? (
                            <select
                              value={reasonMap[it.id] || ADJUSTMENT_REASONS[0]}
                              onChange={(e) =>
                                setReasonMap((prev) => ({ ...prev, [it.id]: e.target.value }))
                              }
                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
                            >
                              {ADJUSTMENT_REASONS.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Count Sheet Notes
            </label>
            <input
              type="text"
              value={countNotes}
              onChange={(e) => setCountNotes(e.target.value)}
              placeholder="Monthly or spot audit remarks..."
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </div>
      </SideDrawer>

      {/* Stock Count Detail Drawer */}
      <SideDrawer
        isOpen={Boolean(detailCount)}
        onClose={() => setDetailCount(null)}
        title={detailCount ? `Count Sheet ${detailCount.countNo}` : 'Count Details'}
        subtitle={
          detailCount
            ? `${detailCount.locationName} · ${formatDate(detailCount.countDate, dateFmt, tz)}`
            : undefined
        }
        size="lg"
      >
        {detailCount && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div>
                <p className="text-slate-500">Status</p>
                <div className="mt-1">
                  <StatusPill
                    tone={(COUNT_STATUS_META[detailCount.status] || COUNT_STATUS_META.draft).tone}
                    label={(COUNT_STATUS_META[detailCount.status] || COUNT_STATUS_META.draft).label}
                  />
                </div>
              </div>
              <div>
                <p className="text-slate-500">Conducted By</p>
                <p className="mt-1 font-semibold">{detailCount.performedByName}</p>
              </div>
              {detailCount.approvedByName && (
                <div>
                  <p className="text-slate-500">Approved By</p>
                  <p className="mt-1 font-semibold">{detailCount.approvedByName}</p>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-800">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-right">Expected</th>
                    <th className="px-3 py-2 text-right">Counted</th>
                    <th className="px-3 py-2 text-right">Variance</th>
                    <th className="px-3 py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailCount.lines.map((l) => (
                    <tr key={l.itemId}>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailCount(null);
                            onViewItem(l.itemId);
                          }}
                          className="font-medium text-[#17294B] hover:underline dark:text-teal-400"
                        >
                          {l.itemCode} — {l.itemName}
                        </button>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {l.expectedQty}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {l.countedQty}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono font-semibold tabular-nums ${
                          l.variance === 0
                            ? 'text-slate-400'
                            : l.variance > 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                        }`}
                      >
                        {l.variance > 0 ? `+${l.variance}` : l.variance}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-300">
                        {l.reason || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </SideDrawer>
    </div>
  );
}
