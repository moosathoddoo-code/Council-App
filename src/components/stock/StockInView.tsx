import React, { useMemo, useState } from 'react';
import {
  PackagePlus,
  Plus,
  Trash2,
  Download,
  ExternalLink,
  Printer,
  AlertCircle,
  CheckCircle2,
  Calendar,
  FileText,
  Upload,
  Clock,
  Eye,
  X,
} from 'lucide-react';
import { doc, type WriteBatch } from 'firebase/firestore';
import { db } from '@/src/firebase/client';
import { commitOpsInChunks, recordAuditLog } from '@/src/firebase/seedService';
import {
  executeStockInTransaction,
  generateIdempotencyKey,
  generateMovementReference,
  MAX_VOUCHER_LINES,
} from '@/src/firebase/stockService';
import {
  deleteStorageObjectSafe,
  resolveDocumentUrl,
  uploadCouncilFile,
  validateUploadFile,
} from '@/src/firebase/storageService';
import { useAuth } from '@/src/context/AuthContext';
import { useLanguage } from '@/src/context/LanguageContext';
import { useToast } from '@/src/context/ToastContext';
import {
  exportRowsToFile,
  formatCurrency,
  formatDate,
  isDateWithinRange,
  toIsoDateLocal,
} from '@/src/utils/dateFormat';
import { ConfirmDialog } from '@/src/components/common/ConfirmDialog';
import { CouncilEmblem } from '@/src/components/common/CouncilEmblem';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { HistoryWindowControls } from '@/src/components/common/QueryWindowBar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { RowActionMenu, type RowActionItem } from '@/src/components/common/RowActionMenu';
import { SideDrawer } from '@/src/components/common/SideDrawer';
import { StatusPill } from '@/src/components/common/StatusBadge';
import type {
  HistoryPaginationState,
  ItemWithCost,
  PurchaseOrder,
  StockMovement,
} from '@/src/types/inventory';

function getMovementPoStatus(m: StockMovement): 'uploaded' | 'pending' {
  return m.poStatus === 'uploaded' || Boolean(m.poFileUrl) || Boolean(m.poFileDataUrl)
    ? 'uploaded'
    : 'pending';
}

interface StockInLine {
  key: string;
  itemId: string;
  quantity: string;
  unitCost: string;
  expiryDate: string;
}

interface StockInViewProps {
  items: ItemWithCost[];
  movements: StockMovement[];
  purchaseOrders?: PurchaseOrder[];
  loading: boolean;
  movementsWindow?: HistoryPaginationState;
  onAddNewItem: () => void;
  onViewItem: (itemId: string) => void;
}

export function StockInView({
  items,
  movements,
  purchaseOrders = [],
  loading,
  movementsWindow,
  onAddNewItem,
  onViewItem,
}: StockInViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();

  const canCreate = hasPermission('stockIn', 'create');
  const canEdit = hasPermission('stockIn', 'edit');
  const canExport = hasPermission('stockIn', 'export');
  const canCreateItem = hasPermission('inventory', 'create');
  const canViewCosts = hasPermission('inventory', 'viewCosts');

  const activeItems = useMemo(
    () => items.filter((i) => !i.isArchived).sort((a, b) => a.name.localeCompare(b.name)),
    [items]
  );

  const openPurchaseOrders = useMemo(
    () =>
      purchaseOrders.filter(
        (po) =>
          po.status === 'approved' ||
          po.status === 'ordered' ||
          po.status === 'partially_received'
      ),
    [purchaseOrders]
  );

  const knownSuppliers = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.supplierName?.trim()) set.add(i.supplierName.trim());
    });
    purchaseOrders.forEach((po) => {
      if (po.supplierName?.trim()) set.add(po.supplierName.trim());
    });
    return Array.from(set).sort();
  }, [items, purchaseOrders]);

  // Receive form state
  const [effectiveDate, setEffectiveDate] = useState(() => toIsoDateLocal());
  const [referenceNo, setReferenceNo] = useState(() => generateMovementReference('GRN'));
  const [selectedPoId, setSelectedPoId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [poSelectedFile, setPoSelectedFile] = useState<File | null>(null);
  const [poFileName, setPoFileName] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<StockInLine[]>([
    { key: 'line_1', itemId: '', quantity: '1', unitCost: '', expiryDate: '' },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // History filters & pagination
  const [searchTerm, setSearchTerm] = useState('');
  const [poFilter, setPoFilter] = useState<'all' | 'pending' | 'uploaded'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    date: true,
    reference: true,
    item: true,
    supplier: true,
    received: true,
    newBalance: true,
    poStatus: true,
    receivedBy: true,
  });

  // Modals & drawer
  const [grnModalRef, setGrnModalRef] = useState<string | null>(null);
  const [previewPoMovement, setPreviewPoMovement] = useState<StockMovement | null>(null);
  const [attachTarget, setAttachTarget] = useState<StockMovement | null>(null);
  const [attachPoNumber, setAttachPoNumber] = useState('');
  const [attachSelectedFile, setAttachSelectedFile] = useState<File | null>(null);
  const [attachFileName, setAttachFileName] = useState('');
  const [attachApplyAllGrn, setAttachApplyAllGrn] = useState(true);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [attachSaving, setAttachSaving] = useState(false);

  const stockInMovements = useMemo(
    () => movements.filter((m) => m.movementType === 'stock_in'),
    [movements]
  );

  const pendingPoCount = useMemo(
    () => stockInMovements.filter((m) => getMovementPoStatus(m) === 'pending').length,
    [stockInMovements]
  );
  const uploadedPoCount = useMemo(
    () => stockInMovements.filter((m) => getMovementPoStatus(m) === 'uploaded').length,
    [stockInMovements]
  );

  const filteredHistory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return stockInMovements.filter((m) => {
      if (poFilter !== 'all' && getMovementPoStatus(m) !== poFilter) {
        return false;
      }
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
          (m.poNumber || '').toLowerCase().includes(q) ||
          (m.supplierName || '').toLowerCase().includes(q) ||
          m.reason.toLowerCase().includes(q) ||
          m.performedByName.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [stockInMovements, poFilter, searchTerm, fromDate, toDateFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredHistory.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedHistory = useMemo(
    () => filteredHistory.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredHistory, safePage, pageSize]
  );

  const grnVoucherRows = useMemo(() => {
    if (!grnModalRef) return [];
    return stockInMovements.filter((m) => m.referenceNo === grnModalRef);
  }, [grnModalRef, stockInMovements]);

  const columns: TableColumnOption[] = [
    { key: 'date', label: 'Date', visible: visibleColumns.date },
    { key: 'reference', label: 'Reference / GRN', visible: visibleColumns.reference },
    { key: 'item', label: 'Item', visible: visibleColumns.item },
    { key: 'supplier', label: 'Supplier', visible: visibleColumns.supplier },
    { key: 'received', label: 'Qty Received', visible: visibleColumns.received },
    { key: 'newBalance', label: 'New Balance', visible: visibleColumns.newBalance },
    { key: 'poStatus', label: 'PO Status', visible: visibleColumns.poStatus },
    { key: 'receivedBy', label: 'Received By', visible: visibleColumns.receivedBy },
  ];

  const handleToggleColumn = (key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSelectPurchaseOrder = (poId: string) => {
    setSelectedPoId(poId);
    if (!poId) return;
    const po = openPurchaseOrders.find((p) => p.id === poId);
    if (!po) return;
    setSupplierName(po.supplierName);
    setPoNumber(po.poNumber);
    const outstandingLines = po.lines
      .filter((l) => l.orderedQty - l.receivedQty > 0)
      .slice(0, MAX_VOUCHER_LINES);
    if (outstandingLines.length > 0) {
      setLines(
        outstandingLines.map((l, idx) => ({
          key: `po_${Date.now()}_${idx}`,
          itemId: l.itemId,
          quantity: String(l.orderedQty - l.receivedQty),
          unitCost: canViewCosts ? String(l.unitCost) : '',
          expiryDate: '',
        }))
      );
    }
  };

  const handleAddLine = () => {
    if (lines.length >= MAX_VOUCHER_LINES) {
      setFormError(
        `A single atomic receipt voucher is limited to ${MAX_VOUCHER_LINES} item lines.`
      );
      return;
    }
    setLines((prev) => [
      ...prev,
      {
        key: `line_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        itemId: '',
        quantity: '1',
        unitCost: '',
        expiryDate: '',
      },
    ]);
  };

  const handleRemoveLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const handleLineChange = (key: string, patch: Partial<StockInLine>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const updated = { ...l, ...patch };
        if (patch.itemId !== undefined) {
          const item = activeItems.find((i) => i.id === patch.itemId);
          if (item) {
            if (canViewCosts && item.unitCost !== undefined) {
              updated.unitCost = String(item.unitCost);
            }
            updated.expiryDate = item.expiryDate || '';
            if (!supplierName && item.supplierName) {
              setSupplierName(item.supplierName);
            }
          }
        }
        return updated;
      })
    );
  };

  const handleResetForm = () => {
    setFormError(null);
    setSelectedPoId('');
    setLines([{ key: `line_${Date.now()}`, itemId: '', quantity: '1', unitCost: '', expiryDate: '' }]);
    setNotes('');
    setSupplierName('');
    setPoNumber('');
    setPoSelectedFile(null);
    setPoFileName('');
    setEffectiveDate(toIsoDateLocal());
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!userProfile) return;

    if (!effectiveDate) {
      setFormError('Please select the date goods were received.');
      return;
    }
    if (lines.some((l) => !l.itemId)) {
      setFormError('Please select an inventory item on every line or remove blank lines.');
      return;
    }
    if (lines.some((l) => !Number.isFinite(Number(l.quantity)) || Number(l.quantity) <= 0)) {
      setFormError('Received quantity must be greater than zero on every line.');
      return;
    }
    if (lines.length > MAX_VOUCHER_LINES) {
      setFormError(`Maximum ${MAX_VOUCHER_LINES} item lines per receipt.`);
      return;
    }

    setConfirmOpen(true);
  };

  const handleConfirmSubmit = async () => {
    if (!userProfile) return;

    const cleanRef = referenceNo.trim() || generateMovementReference('GRN');
    const cleanSupplier = supplierName.trim();
    const cleanPoNumber = poNumber.trim().slice(0, 64);

    let uploadedStoragePath: string | undefined;
    setSubmitting(true);
    try {
      let poStatus: 'uploaded' | 'pending' = 'pending';
      let uploadedMeta:
        | { fileName: string; storagePath: string; downloadUrl: string; mimeType: string; sizeBytes: number }
        | undefined;

      if (poSelectedFile) {
        uploadedMeta = await uploadCouncilFile({
          file: poSelectedFile,
          folder: 'purchase-orders',
          recordId: cleanRef,
        });
        uploadedStoragePath = uploadedMeta.storagePath;
        poStatus = 'uploaded';
      }

      const selectedPo = openPurchaseOrders.find((p) => p.id === selectedPoId);

      const res = await executeStockInTransaction({
        lines: lines.map((l) => ({
          itemId: l.itemId,
          quantity: Number(l.quantity),
          ...(canViewCosts && l.unitCost.trim() !== '' ? { unitCost: Number(l.unitCost) } : {}),
          ...(l.expiryDate ? { expiryDate: l.expiryDate } : {}),
        })),
        supplierName: cleanSupplier || selectedPo?.supplierName || 'Council Supplier',
        supplierId: selectedPo?.supplierId,
        referenceNo: cleanRef,
        effectiveDate,
        notes: notes.trim() || undefined,
        poStatus,
        poNumber: cleanPoNumber || undefined,
        poFileName: uploadedMeta?.fileName,
        poStoragePath: uploadedMeta?.storagePath,
        poFileUrl: uploadedMeta?.downloadUrl,
        poMimeType: uploadedMeta?.mimeType,
        poFileSize: uploadedMeta?.sizeBytes,
        purchaseOrderId: selectedPoId || undefined,
        updateItemCosts: canViewCosts,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
        idempotencyKey: generateIdempotencyKey('stock_in'),
      });

      showToast(
        'Stock Received',
        poStatus === 'uploaded' ? 'success' : 'warning',
        poStatus === 'uploaded'
          ? `${res.referenceNo} recorded atomically with Purchase Order attached.`
          : `${res.referenceNo} recorded atomically. No PO uploaded — marked as Pending.`
      );

      handleResetForm();
      setReferenceNo(generateMovementReference('GRN'));
      setConfirmOpen(false);
      setGrnModalRef(res.referenceNo);
    } catch (err) {
      if (uploadedStoragePath) {
        await deleteStorageObjectSafe(uploadedStoragePath);
      }
      setConfirmOpen(false);
      setFormError(err instanceof Error ? err.message : 'Unable to record received stock.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSelectPoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    try {
      validateUploadFile(file);
      setPoSelectedFile(file);
      setPoFileName(file.name.slice(0, 140));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Invalid Purchase Order file.');
    }
  };

  const openAttachPoModal = (movement: StockMovement) => {
    setAttachTarget(movement);
    setAttachPoNumber(movement.poNumber || '');
    setAttachSelectedFile(null);
    setAttachFileName('');
    setAttachApplyAllGrn(true);
    setAttachError(null);
  };

  const handleSelectAttachFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAttachError(null);
    try {
      validateUploadFile(file);
      setAttachSelectedFile(file);
      setAttachFileName(file.name.slice(0, 140));
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Invalid Purchase Order file.');
    }
  };

  const handleSaveAttachedPo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attachTarget || !userProfile) return;
    if (!attachSelectedFile) {
      setAttachError('Please select a Purchase Order file (PDF, image, DOCX, or XLSX) to upload.');
      return;
    }

    setAttachSaving(true);
    setAttachError(null);
    let uploadedStoragePath: string | undefined;
    try {
      const uploaded = await uploadCouncilFile({
        file: attachSelectedFile,
        folder: 'purchase-orders',
        recordId: attachTarget.referenceNo || attachTarget.id,
      });
      uploadedStoragePath = uploaded.storagePath;

      const targets =
        attachApplyAllGrn && attachTarget.referenceNo
          ? stockInMovements.filter(
              (m) =>
                m.referenceNo === attachTarget.referenceNo &&
                getMovementPoStatus(m) === 'pending'
            )
          : [attachTarget];

      const cleanPoNum = attachPoNumber.trim().slice(0, 64);
      const ops: ((batch: WriteBatch) => void)[] = targets.map((m) => (b) => {
        const patch: Record<string, unknown> = {
          poStatus: 'uploaded',
          poFileName: uploaded.fileName,
          poStoragePath: uploaded.storagePath,
          poFileUrl: uploaded.downloadUrl,
          poMimeType: uploaded.mimeType,
          poFileSize: uploaded.sizeBytes,
        };
        if (cleanPoNum) {
          patch.poNumber = cleanPoNum;
        }
        b.update(doc(db, 'stockMovements', m.id), patch);
      });

      await commitOpsInChunks(ops, 8, 'stockIn');

      await recordAuditLog({
        action: 'PO_UPLOADED',
        module: 'stockIn',
        targetLabel: attachTarget.referenceNo || attachTarget.itemCode,
        referenceNo: cleanPoNum || attachTarget.referenceNo,
        details: `Uploaded Purchase Order (${uploaded.fileName}${
          cleanPoNum ? `, PO #${cleanPoNum}` : ''
        }) for ${targets.length} pending receipt line(s).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        'Purchase Order Uploaded',
        'success',
        `PO attached to ${targets.length} receipt line${targets.length === 1 ? '' : 's'}.`
      );
      setAttachTarget(null);
    } catch (err) {
      if (uploadedStoragePath) {
        await deleteStorageObjectSafe(uploadedStoragePath);
      }
      setAttachError(err instanceof Error ? err.message : 'Unable to save Purchase Order.');
    } finally {
      setAttachSaving(false);
    }
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    const rows = filteredHistory.map((m) => ({
      'Date Received': formatDate(
        m.effectiveDate || m.createdAt,
        appConfig.dateFormat,
        appConfig.timeZone
      ),
      'Reference / GRN': m.referenceNo || '—',
      'PO Number': m.poNumber || '—',
      'PO Status': getMovementPoStatus(m) === 'uploaded' ? 'Uploaded' : 'Pending',
      'Item Code': m.itemCode,
      'Item Name': m.itemName,
      Supplier: m.supplierName || '—',
      'Qty Received': m.quantityChange,
      Unit: m.unitName,
      'Previous Qty': m.previousQty,
      'New Qty': m.newQty,
      'Received By': m.performedByName,
      Notes: m.notes || '',
    }));
    exportRowsToFile(rows, 'Stock In', 'stock-in-history', format, appConfig.councilName);
    showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} stock-in records exported.`);
  };

  const previewPoUrl = previewPoMovement
    ? resolveDocumentUrl({
        storageUrl: previewPoMovement.poFileUrl,
        legacyDataUrl: previewPoMovement.poFileDataUrl,
      })
    : null;
  const previewIsImage = Boolean(
    previewPoUrl &&
      (previewPoUrl.startsWith('data:image/') ||
        previewPoMovement?.poMimeType?.startsWith('image/') ||
        /\.(png|jpe?g|webp)(\?|$)/i.test(previewPoUrl))
  );

  return (
    <div className="space-y-6">
      {/* Page Intro Bar */}
      <div className="erp-card flex flex-col justify-between gap-4 p-6 sm:flex-row sm:items-center">
        <div>
          <h2 className="erp-section-title">Goods Received Entry</h2>
          <p className="erp-caption mt-1">
            Record incoming council supplies atomically against Purchase Orders. Stock balances and PO progress update together.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canCreateItem && (
            <button
              type="button"
              onClick={onAddNewItem}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <Plus className="h-4 w-4 text-[#009C91]" strokeWidth={1.75} />
              Register New Item
            </button>
          )}
        </div>
      </div>

      {/* Receive Stock Form */}
      {canCreate && (
        <section className="erp-card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-50 text-[#009C91] dark:bg-teal-950/60 dark:text-teal-400">
              <PackagePlus className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="erp-section-title">New Stock Receipt (GRN)</h3>
              <p className="erp-caption">
                Complete receipt metadata, link an open PO if applicable, and attach the PO file.
              </p>
            </div>
          </div>

          {activeItems.length === 0 ? (
            <div className="m-6 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
              No active items are in the catalogue yet.{' '}
              {canCreateItem && (
                <button
                  type="button"
                  onClick={onAddNewItem}
                  className="font-semibold underline underline-offset-2"
                >
                  Register your first item
                </button>
              )}{' '}
              before receiving stock.
            </div>
          ) : (
            <form onSubmit={handleSubmit}>
              <div className="space-y-6 p-6">
                {formError && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                    <p>{formError}</p>
                  </div>
                )}

                {openPurchaseOrders.length > 0 && (
                  <div className="rounded-xl border border-teal-200/80 bg-teal-50/40 p-4 dark:border-teal-900/50 dark:bg-teal-950/20">
                    <label className="block text-xs font-semibold text-[#17294B] dark:text-teal-300">
                      Link Approved / Open Purchase Order (Optional)
                    </label>
                    <select
                      value={selectedPoId}
                      onChange={(e) => handleSelectPurchaseOrder(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="">Direct Stock Receipt (No PO Link)</option>
                      {openPurchaseOrders.map((po) => (
                        <option key={po.id} value={po.id}>
                          {po.poNumber} — {po.supplierName} ({po.totalReceivedQty}/{po.totalOrderedQty} received · {po.status.replace('_', ' ')})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Section 1: Receipt Metadata */}
                <div>
                  <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    1. Receipt Details
                  </h4>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Date Received *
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
                        Delivery Note / GRN No. *
                      </label>
                      <input
                        type="text"
                        required
                        value={referenceNo}
                        onChange={(e) => setReferenceNo(e.target.value)}
                        placeholder="GRN-20261206-0001"
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        Unique voucher reference
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Supplier / Source
                      </label>
                      <input
                        type="text"
                        list="stock-in-suppliers"
                        value={supplierName}
                        onChange={(e) => setSupplierName(e.target.value)}
                        placeholder="e.g. Malé Stationery Ltd."
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                      <datalist id="stock-in-suppliers">
                        {knownSuppliers.map((sup) => (
                          <option key={sup} value={sup} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Received By
                      </label>
                      <input
                        type="text"
                        readOnly
                        value={userProfile?.fullName || ''}
                        className="mt-1.5 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400"
                      />
                    </div>
                  </div>
                </div>

                {/* Section 2: Line items */}
                <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                  <div className="mb-3 flex items-center justify-between">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      2. Items Received (<span className="tabular-nums">{lines.length}</span> / {MAX_VOUCHER_LINES})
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
                      const projectedQty = selectedItem
                        ? selectedItem.currentQty + (Number.isFinite(qtyNum) ? qtyNum : 0)
                        : null;

                      return (
                        <div
                          key={line.key}
                          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60 md:grid-cols-12 md:items-end"
                        >
                          <div className="md:col-span-5">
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
                                <option key={it.id} value={it.id}>
                                  {it.itemCode} — {it.name} (In stock: {it.currentQty} {it.unitName})
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="md:col-span-2">
                            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                              Qty Received *
                            </label>
                            <input
                              type="number"
                              min={1}
                              step="1"
                              required
                              value={line.quantity}
                              onChange={(e) => handleLineChange(line.key, { quantity: e.target.value })}
                              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm tabular-nums text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                          </div>

                          {canViewCosts && (
                            <div className="md:col-span-2">
                              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                                Unit Cost ({appConfig.currencySymbol})
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={line.unitCost}
                                onChange={(e) => handleLineChange(line.key, { unitCost: e.target.value })}
                                placeholder="Optional"
                                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm tabular-nums text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                              />
                            </div>
                          )}

                          <div className={canViewCosts ? 'md:col-span-2' : 'md:col-span-4'}>
                            {selectedItem?.trackExpiry && (
                              <div className="mb-1.5">
                                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                                  Batch Expiry Date
                                </label>
                                <input
                                  type="date"
                                  value={line.expiryDate}
                                  onChange={(e) =>
                                    handleLineChange(line.key, { expiryDate: e.target.value })
                                  }
                                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                                />
                              </div>
                            )}
                            <div className="pb-1 text-xs text-slate-500 dark:text-slate-400">
                              {selectedItem ? (
                                <span className="inline-flex flex-wrap items-center gap-1">
                                  <span>{t('stock.resultingBalance')}:</span>
                                  <strong className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                                    {projectedQty} {selectedItem.unitName}
                                  </strong>
                                </span>
                              ) : (
                                <span>Select an item</span>
                              )}
                            </div>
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

                {/* Section 3: Purchase Order (PO) Upload Panel */}
                <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        3. Purchase Order (PO) Attachment
                      </h4>
                      <p className="erp-caption mt-0.5">
                        Upload the Purchase Order (PDF, JPG, PNG, WebP, DOCX, XLSX up to 10 MB). Entries without a PO are marked Pending until uploaded.
                      </p>
                    </div>
                    {poSelectedFile ? (
                      <StatusPill
                        tone="success"
                        label="PO Uploaded"
                        icon={<CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />}
                      />
                    ) : (
                      <StatusPill
                        tone="warning"
                        label="PO Pending"
                        icon={<Clock className="h-3 w-3" strokeWidth={1.75} />}
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60 md:grid-cols-3 md:items-end">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        PO Number (Optional)
                      </label>
                      <input
                        type="text"
                        value={poNumber}
                        onChange={(e) => setPoNumber(e.target.value)}
                        placeholder="e.g. PO-2026-042"
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        PO Document (Firebase Storage)
                      </label>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                          <Upload className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
                          <span>{poSelectedFile ? 'Replace PO File' : 'Choose PO File'}</span>
                          <input
                            type="file"
                            accept=".pdf,.doc,.docx,.xls,.xlsx,image/png,image/jpeg,image/webp"
                            onChange={handleSelectPoFile}
                            className="sr-only"
                          />
                        </label>

                        {poSelectedFile ? (
                          <div className="flex min-w-0 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs dark:border-emerald-900/50 dark:bg-slate-900">
                            <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={1.75} />
                            <span className="max-w-[200px] truncate font-medium text-slate-800 dark:text-slate-200">
                              {poFileName}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setPoSelectedFile(null);
                                setPoFileName('');
                              }}
                              title="Remove PO file"
                              className="rounded p-0.5 text-slate-400 hover:text-red-600"
                            >
                              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            No file selected — will save as PO Pending
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Delivery Notes */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Delivery Notes / Remarks
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional invoice details, inspection remarks, or storage shelf..."
                    className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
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
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#17294B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                  {submitting ? 'Recording Stock...' : 'Confirm & Enter Stock'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Goods Received History */}
      <section className="erp-card overflow-hidden">
        <div className="flex flex-col justify-between gap-2 border-b border-slate-200 px-6 py-5 sm:flex-row sm:items-center dark:border-slate-800">
          <div>
            <h3 className="erp-section-title">
              Goods Received History (<span className="tabular-nums">{filteredHistory.length}</span>)
            </h3>
            <p className="erp-caption mt-0.5">
              Audit trail of all deliveries.
              {pendingPoCount > 0 ? ` ${pendingPoCount} entry(s) pending PO upload.` : ''}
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
          searchPlaceholder="Search GRN no, PO no, item, or supplier..."
          filterChips={[
            { id: 'all', label: 'All Receipts', count: stockInMovements.length },
            { id: 'pending', label: 'PO Pending', count: pendingPoCount },
            { id: 'uploaded', label: 'PO Uploaded', count: uploadedPoCount },
          ]}
          activeFilter={poFilter}
          onFilterChange={(id) => {
            setPoFilter(id as 'all' | 'pending' | 'uploaded');
            setPage(1);
          }}
          columns={columns}
          onToggleColumn={handleToggleColumn}
          onExport={canExport ? handleExport : undefined}
          extraControls={
            <div className="flex flex-wrap items-center gap-2">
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
              {(fromDate || toDateFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setFromDate('');
                    setToDateFilter('');
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-[#009C91] hover:bg-slate-50 dark:border-slate-700"
                >
                  Clear dates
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
              No stock receiving records match the selected criteria.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                <tr>
                  {visibleColumns.date && <th className="px-4 py-3">Date</th>}
                  {visibleColumns.reference && <th className="px-4 py-3">Reference</th>}
                  {visibleColumns.item && <th className="px-4 py-3">Item</th>}
                  {visibleColumns.supplier && <th className="px-4 py-3">Supplier</th>}
                  {visibleColumns.received && <th className="px-4 py-3 text-right">Received</th>}
                  {visibleColumns.newBalance && <th className="px-4 py-3 text-right">New Balance</th>}
                  {visibleColumns.poStatus && <th className="px-4 py-3">PO Status</th>}
                  {visibleColumns.receivedBy && <th className="px-4 py-3">Received By</th>}
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedHistory.map((m) => {
                  const poSt = getMovementPoStatus(m);
                  const docUrl = resolveDocumentUrl({
                    storageUrl: m.poFileUrl,
                    legacyDataUrl: m.poFileDataUrl,
                  });
                  const rowActions: RowActionItem[] = [
                    {
                      label: 'View GRN Voucher',
                      icon: <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !m.referenceNo,
                      onClick: () => m.referenceNo && setGrnModalRef(m.referenceNo),
                    },
                    {
                      label: 'Preview Uploaded PO',
                      icon: <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !docUrl,
                      onClick: () => setPreviewPoMovement(m),
                    },
                    {
                      label: poSt === 'pending' ? 'Upload PO Document' : 'Replace PO Document',
                      icon: <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !(canCreate || canEdit),
                      tone: poSt === 'pending' ? 'accent' : 'default',
                      onClick: () => openAttachPoModal(m),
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
                      {visibleColumns.reference && (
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
                      {visibleColumns.supplier && (
                        <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300">
                          {m.supplierName || '—'}
                        </td>
                      )}
                      {visibleColumns.received && (
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          +{m.quantityChange} {m.unitName}
                        </td>
                      )}
                      {visibleColumns.newBalance && (
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {m.newQty} {m.unitName}
                        </td>
                      )}
                      {visibleColumns.poStatus && (
                        <td className="whitespace-nowrap px-4 py-3.5">
                          {poSt === 'uploaded' ? (
                            <StatusPill
                              tone="success"
                              label="Uploaded"
                              icon={<CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />}
                            />
                          ) : (
                            <StatusPill
                              tone="warning"
                              label="Pending"
                              icon={<Clock className="h-3 w-3" strokeWidth={1.75} />}
                            />
                          )}
                          {m.poNumber && (
                            <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              PO: {m.poNumber}
                            </p>
                          )}
                        </td>
                      )}
                      {visibleColumns.receivedBy && (
                        <td className="whitespace-nowrap px-4 py-3.5 text-slate-600 dark:text-slate-300">
                          {m.performedByName}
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

      {/* Printable Goods Received Note Modal */}
      {grnModalRef && grnVoucherRows.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="no-print mb-4 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Goods Received Note — {grnModalRef}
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
                  onClick={() => setGrnModalRef(null)}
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
                      Official Goods Received Note (GRN)
                    </p>
                  </div>
                </div>
                <div className="text-right text-xs">
                  <p className="font-mono font-semibold text-[#17294B] dark:text-teal-400">
                    {grnModalRef}
                  </p>
                  <p className="mt-0.5 text-slate-500">
                    Date:{' '}
                    {formatDate(
                      grnVoucherRows[0].effectiveDate || grnVoucherRows[0].createdAt,
                      appConfig.dateFormat,
                      appConfig.timeZone
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-3">
                <div>
                  <p className="text-slate-500">Supplier / Source</p>
                  <p className="mt-0.5 font-semibold">
                    {grnVoucherRows[0].supplierName || 'Council Replenishment'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Received By</p>
                  <p className="mt-0.5 font-semibold">{grnVoucherRows[0].performedByName}</p>
                </div>
                <div>
                  <p className="text-slate-500">Purchase Order (PO)</p>
                  <p className="mt-0.5 font-semibold">
                    {getMovementPoStatus(grnVoucherRows[0]) === 'uploaded'
                      ? `Uploaded${grnVoucherRows[0].poNumber ? ` (${grnVoucherRows[0].poNumber})` : ''}`
                      : `Pending${grnVoucherRows[0].poNumber ? ` (${grnVoucherRows[0].poNumber})` : ''}`}
                  </p>
                </div>
              </div>

              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-y border-slate-300 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                    <th className="px-3 py-2">Code</th>
                    <th className="px-3 py-2">Item Description</th>
                    <th className="px-3 py-2">Unit</th>
                    <th className="px-3 py-2 text-right">Qty Received</th>
                    {canViewCosts && <th className="px-3 py-2 text-right">Current Value</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {grnVoucherRows.map((row) => {
                    const matched = items.find((i) => i.id === row.itemId);
                    const val = (matched?.unitCost ?? 0) * row.quantityChange;
                    return (
                      <tr key={row.id}>
                        <td className="px-3 py-2 font-mono">{row.itemCode}</td>
                        <td className="px-3 py-2">{row.itemName}</td>
                        <td className="px-3 py-2">{row.unitName}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                          +{row.quantityChange}
                        </td>
                        {canViewCosts && (
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatCurrency(
                              val,
                              appConfig.currencySymbol,
                              appConfig.currencyPosition
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              {grnVoucherRows[0].notes && (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  <strong>Notes:</strong> {grnVoucherRows[0].notes}
                </p>
              )}

              <div className="grid grid-cols-2 gap-8 pt-8 text-xs">
                <div>
                  <div className="border-t border-slate-400 pt-1.5">
                    <p className="font-semibold">Received &amp; Verified By</p>
                    <p className="text-slate-500">{grnVoucherRows[0].performedByName}</p>
                  </div>
                </div>
                <div>
                  <div className="border-t border-slate-400 pt-1.5">
                    <p className="font-semibold">Delivered By / Carrier</p>
                    <p className="text-slate-500">Signature &amp; Date</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Attach PO Side Drawer */}
      <SideDrawer
        isOpen={Boolean(attachTarget)}
        onClose={() => setAttachTarget(null)}
        title="Upload Purchase Order (PO)"
        subtitle={
          attachTarget
            ? `${attachTarget.referenceNo || attachTarget.itemCode} · ${attachTarget.itemName}`
            : undefined
        }
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setAttachTarget(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="attach-po-form"
              disabled={attachSaving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
              {attachSaving ? 'Uploading...' : 'Save & Mark Uploaded'}
            </button>
          </>
        }
      >
        {attachTarget && (
          <form id="attach-po-form" onSubmit={handleSaveAttachedPo} className="space-y-5">
            {attachError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                <p>{attachError}</p>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                PO Number (Optional)
              </label>
              <input
                type="text"
                value={attachPoNumber}
                onChange={(e) => setAttachPoNumber(e.target.value)}
                placeholder="e.g. PO-2026-042"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Purchase Order File (PDF, Image, DOCX, XLSX up to 10 MB) *
              </label>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Upload className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
                  <span>{attachSelectedFile ? 'Change File' : 'Select PO File'}</span>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,image/png,image/jpeg,image/webp"
                    onChange={handleSelectAttachFile}
                    className="sr-only"
                  />
                </label>
                {attachFileName && (
                  <span className="max-w-[230px] truncate text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    {attachFileName}
                  </span>
                )}
              </div>
            </div>

            {attachTarget.referenceNo &&
              stockInMovements.filter(
                (m) =>
                  m.referenceNo === attachTarget.referenceNo &&
                  getMovementPoStatus(m) === 'pending'
              ).length > 1 && (
                <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={attachApplyAllGrn}
                    onChange={(e) => setAttachApplyAllGrn(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#009C91]"
                  />
                  Apply this PO to all pending lines in {attachTarget.referenceNo}
                </label>
              )}
          </form>
        )}
      </SideDrawer>

      {/* Preview Uploaded PO Modal */}
      {previewPoMovement && previewPoUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Purchase Order —{' '}
                  {previewPoMovement.poNumber ||
                    previewPoMovement.referenceNo ||
                    previewPoMovement.itemCode}
                </h3>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {previewPoMovement.poFileName || 'Attached Purchase Order'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewPoUrl}
                  target="_blank"
                  rel="noreferrer"
                  download={previewPoMovement.poFileName || 'purchase-order'}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#20385F]"
                >
                  {previewPoUrl.startsWith('https://') ? (
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                  Open / Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewPoMovement(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
              {previewIsImage ? (
                <img
                  src={previewPoUrl}
                  alt={previewPoMovement.poFileName || 'Purchase Order'}
                  className="mx-auto max-h-[70vh] w-auto object-contain"
                />
              ) : (
                <iframe
                  title={previewPoMovement.poFileName || 'Purchase Order PDF'}
                  src={previewPoUrl}
                  className="h-[68vh] w-full rounded border-0 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmOpen}
        title={t('stock.confirmReceiptTitle')}
        message={`Post GRN ${referenceNo.trim() || 'auto'} for ${lines.length} line item(s) received from ${supplierName.trim() || 'Council Supplier'}?`}
        details={
          <div className="max-h-48 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 text-[11px] text-slate-500 dark:bg-slate-800">
                <tr>
                  <th className="px-2.5 py-1.5">Item</th>
                  <th className="px-2.5 py-1.5 text-end">Add</th>
                  <th className="px-2.5 py-1.5 text-end">{t('stock.resultingBalance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {lines.map((l) => {
                  const matched = activeItems.find((i) => i.id === l.itemId);
                  const qty = Number(l.quantity || '0');
                  const nextBal = (matched?.currentQty ?? 0) + (Number.isFinite(qty) ? qty : 0);
                  return (
                    <tr key={l.key}>
                      <td className="px-2.5 py-1.5 font-medium text-slate-800 dark:text-slate-200">
                        {matched?.name || l.itemId}
                      </td>
                      <td className="px-2.5 py-1.5 text-end font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        +{qty}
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
        confirmLabel="Post Stock Receipt"
        variant="primary"
        busy={submitting}
        onConfirm={handleConfirmSubmit}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
