import React, { useMemo, useState } from 'react';
import {
  Building2,
  FileSpreadsheet,
  Plus,
  Pencil,
  Trash2,
  Upload,
  CheckCircle2,
  AlertCircle,
  Eye,
  Download,
  X,
  PackageCheck,
  Send,
  Ban,
  Archive,
  RotateCcw,
  AlertTriangle,
  Printer,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase/client';
import { recordAuditLog } from '@/src/firebase/seedService';
import {
  executeStockInTransaction,
  generateIdempotencyKey,
  generateMovementReference,
  makeEntityId,
  MAX_VOUCHER_LINES,
} from '@/src/firebase/stockService';
import {
  deleteStorageObjectSafe,
  resolveDocumentUrl,
  uploadCouncilFile,
  validateUploadFile,
} from '@/src/firebase/storageService';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import {
  exportRowsToFile,
  formatCurrency,
  formatDate,
  isLowStockUnderFive,
  toIsoDateLocal,
} from '@/src/utils/dateFormat';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { HistoryWindowControls } from '@/src/components/common/QueryWindowBar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { RowActionMenu, type RowActionItem } from '@/src/components/common/RowActionMenu';
import { SideDrawer } from '@/src/components/common/SideDrawer';
import { StatusPill, type StatusPillTone } from '@/src/components/common/StatusBadge';
import type {
  ItemWithCost,
  OlderRecordsToggleState,
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseOrderStatus,
  SupplierRecord,
} from '@/src/types/inventory';

interface SuppliersAndPOViewProps {
  items: ItemWithCost[];
  suppliers: SupplierRecord[];
  purchaseOrders: PurchaseOrder[];
  loading: boolean;
  poWindow?: OlderRecordsToggleState;
  onViewItem: (itemId: string) => void;
}

interface PoLineDraft {
  key: string;
  itemId: string;
  orderedQty: string;
  unitCost: string;
}

const PO_STATUS_META: Record<PurchaseOrderStatus, { label: string; tone: StatusPillTone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  pending_approval: { label: 'Pending Approval', tone: 'warning' },
  approved: { label: 'Approved', tone: 'teal' },
  ordered: { label: 'Ordered', tone: 'warning' },
  partially_received: { label: 'Partially Received', tone: 'warning' },
  received: { label: 'Received', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

function generatePoNumber(orders: PurchaseOrder[]): string {
  const year = new Date().getFullYear();
  return `PO-${year}-${String(orders.length + 1).padStart(3, '0')}`;
}

function generateSupplierCode(suppliers: SupplierRecord[]): string {
  return `SUP-${String(suppliers.length + 1).padStart(3, '0')}`;
}

export function SuppliersAndPOView({
  items,
  suppliers,
  purchaseOrders,
  loading,
  poWindow,
  onViewItem,
}: SuppliersAndPOViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { showToast } = useToast();

  const isAdmin = userProfile?.role === 'administrator';
  const canCreate = hasPermission('suppliers', 'create');
  const canEdit = hasPermission('suppliers', 'edit');
  const canArchive = hasPermission('suppliers', 'archive');
  const canExport = hasPermission('suppliers', 'export');
  const canReceiveStock = isAdmin || hasPermission('stockIn', 'create');
  const canApprovePO =
    isAdmin || hasPermission('requests', 'approve') || hasPermission('suppliers', 'edit');
  const canViewCosts =
    hasPermission('inventory', 'viewCosts') ||
    hasPermission('reports', 'viewFinancial') ||
    userProfile?.role === 'procurement_officer';

  const dateFmt = appConfig.dateFormat ?? 'DD MMM YYYY';
  const tz = appConfig.timeZone ?? 'Indian/Maldives';

  const [activeTab, setActiveTab] = useState<'pos' | 'suppliers'>('pos');
  const [searchTerm, setSearchTerm] = useState('');
  const [poStatusFilter, setPoStatusFilter] = useState<'all' | PurchaseOrderStatus>('all');
  const [supplierFilter, setSupplierFilter] = useState<'all' | 'active' | 'archived'>('active');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // PO Drawer state
  const [poDrawerOpen, setPoDrawerOpen] = useState(false);
  const [editingPo, setEditingPo] = useState<PurchaseOrder | null>(null);
  const [poNumber, setPoNumber] = useState('');
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poOrderDate, setPoOrderDate] = useState(() => toIsoDateLocal(new Date(), tz));
  const [poExpectedDate, setPoExpectedDate] = useState('');
  const [poQuotationRef, setPoQuotationRef] = useState('');
  const [poSupplierRef, setPoSupplierRef] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poLines, setPoLines] = useState<PoLineDraft[]>([
    { key: 'po_l_1', itemId: '', orderedQty: '1', unitCost: '0' },
  ]);
  const [poFile, setPoFile] = useState<File | null>(null);
  const [poFileName, setPoFileName] = useState('');
  const [poSaving, setPoSaving] = useState(false);
  const [poError, setPoError] = useState<string | null>(null);

  // PO Detail & Receive Delivery drawers
  const [detailPo, setDetailPo] = useState<PurchaseOrder | null>(null);
  const [receiveTarget, setReceiveTarget] = useState<PurchaseOrder | null>(null);
  const [receiveQuantities, setReceiveQuantities] = useState<Record<string, string>>({});
  const [receiveRefNo, setReceiveRefNo] = useState('');
  const [receiveDate, setReceiveDate] = useState(() => toIsoDateLocal(new Date(), tz));
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiveFile, setReceiveFile] = useState<File | null>(null);
  const [receiveFileName, setReceiveFileName] = useState('');
  const [receiveIdempotencyKey, setReceiveIdempotencyKey] = useState('');
  const [receiving, setReceiving] = useState(false);
  const [receiveError, setReceiveError] = useState<string | null>(null);

  // Preview attachment
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    fileName: string;
    url: string;
  } | null>(null);

  // Supplier Drawer state
  const [supDrawerOpen, setSupDrawerOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierRecord | null>(null);
  const [supCode, setSupCode] = useState('');
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');
  const [supTin, setSupTin] = useState('');
  const [supAddress, setSupAddress] = useState('');
  const [supNotes, setSupNotes] = useState('');
  const [supSaving, setSupSaving] = useState(false);
  const [supError, setSupError] = useState<string | null>(null);

  const activeItems = useMemo(
    () => items.filter((i) => !i.isArchived).sort((a, b) => a.name.localeCompare(b.name)),
    [items]
  );

  const activeSuppliers = useMemo(
    () => suppliers.filter((s) => s.isActive).sort((a, b) => a.name.localeCompare(b.name)),
    [suppliers]
  );

  const lowStockReorderCandidates = useMemo(
    () =>
      activeItems.filter(
        (i) => i.currentQty <= i.reorderLevel || isLowStockUnderFive(i.currentQty, i.isArchived)
      ),
    [activeItems]
  );

  const filteredPOs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return purchaseOrders
      .filter((po) => {
        if (poStatusFilter !== 'all' && po.status !== poStatusFilter) return false;
        if (q) {
          const hit =
            po.poNumber.toLowerCase().includes(q) ||
            po.supplierName.toLowerCase().includes(q) ||
            (po.quotationRef || '').toLowerCase().includes(q) ||
            po.lines.some((l) => l.itemName.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  }, [purchaseOrders, searchTerm, poStatusFilter]);

  const filteredSuppliers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return suppliers
      .filter((s) => {
        if (supplierFilter === 'active' && !s.isActive) return false;
        if (supplierFilter === 'archived' && s.isActive) return false;
        if (q) {
          const hit =
            s.name.toLowerCase().includes(q) ||
            s.code.toLowerCase().includes(q) ||
            (s.contactPerson || '').toLowerCase().includes(q) ||
            (s.phone || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [suppliers, searchTerm, supplierFilter]);

  const totalItemsInView =
    activeTab === 'pos' ? filteredPOs.length : filteredSuppliers.length;
  const totalPages = Math.max(1, Math.ceil(totalItemsInView / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedPOs = useMemo(
    () => filteredPOs.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredPOs, safePage, pageSize]
  );
  const pagedSuppliers = useMemo(
    () => filteredSuppliers.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredSuppliers, safePage, pageSize]
  );

  // Open PO Create Drawer (optionally seeded with low-stock items)
  const openCreatePoDrawer = (prefillItems?: ItemWithCost[]) => {
    setEditingPo(null);
    setPoNumber(generatePoNumber(purchaseOrders));
    setPoSupplierId(activeSuppliers[0]?.id || '');
    setPoOrderDate(toIsoDateLocal(new Date(), tz));
    setPoExpectedDate('');
    setPoQuotationRef('');
    setPoSupplierRef('');
    setPoNotes('');
    setPoFile(null);
    setPoFileName('');
    setPoError(null);
    if (prefillItems && prefillItems.length > 0) {
      setPoLines(
        prefillItems.slice(0, MAX_VOUCHER_LINES).map((it, idx) => ({
          key: `reorder_${idx}_${it.id}`,
          itemId: it.id,
          orderedQty: String(Math.max(1, it.reorderLevel * 2 - it.currentQty)),
          unitCost: String(it.unitCost ?? 0),
        }))
      );
    } else {
      setPoLines([{ key: `po_l_${Date.now()}`, itemId: '', orderedQty: '1', unitCost: '0' }]);
    }
    setPoDrawerOpen(true);
  };

  const openEditPoDrawer = (po: PurchaseOrder) => {
    setEditingPo(po);
    setPoNumber(po.poNumber);
    setPoSupplierId(po.supplierId);
    setPoOrderDate(po.orderDate);
    setPoExpectedDate(po.expectedDeliveryDate || '');
    setPoQuotationRef(po.quotationRef || '');
    setPoSupplierRef(po.supplierReference || '');
    setPoNotes(po.notes || '');
    setPoFile(null);
    setPoFileName(po.attachmentFileName || '');
    setPoError(null);
    setPoLines(
      po.lines.map((l, idx) => ({
        key: `edit_po_${idx}_${l.itemId}`,
        itemId: l.itemId,
        orderedQty: String(l.orderedQty),
        unitCost: String(l.unitCost),
      }))
    );
    setPoDrawerOpen(true);
  };

  const handleSavePO = async (targetStatus: 'draft' | 'pending_approval') => {
    if (!userProfile) return;
    setPoError(null);

    const supplier = suppliers.find((s) => s.id === poSupplierId);
    if (!supplier) {
      setPoError('Please select a supplier first (add a supplier in the Suppliers tab if none exist).');
      return;
    }
    const cleanPoNum = poNumber.trim().toUpperCase();
    if (cleanPoNum.length < 2) {
      setPoError('Please enter a valid PO Number.');
      return;
    }
    if (poLines.length === 0 || poLines.length > MAX_VOUCHER_LINES) {
      setPoError(`A Purchase Order supports 1 to ${MAX_VOUCHER_LINES} line items for atomic receiving.`);
      return;
    }
    if (poLines.some((l) => !l.itemId)) {
      setPoError('Please select an inventory item on every PO line.');
      return;
    }

    const seen = new Set<string>();
    const builtLines: PurchaseOrderLine[] = [];
    let totalOrderedQty = 0;
    let totalAmount = 0;

    for (const line of poLines) {
      if (seen.has(line.itemId)) {
        setPoError('Duplicate items found in the PO. Combine them onto a single line.');
        return;
      }
      seen.add(line.itemId);
      const qty = Number(line.orderedQty);
      const cost = Number(line.unitCost || 0);
      if (!Number.isFinite(qty) || qty <= 0) {
        setPoError('Ordered quantity must be greater than zero.');
        return;
      }
      if (!Number.isFinite(cost) || cost < 0) {
        setPoError('Unit price cannot be negative.');
        return;
      }
      const item = activeItems.find((i) => i.id === line.itemId);
      if (!item) {
        setPoError('One selected item is no longer active.');
        return;
      }
      totalOrderedQty += qty;
      totalAmount += qty * cost;
      builtLines.push({
        itemId: item.id,
        itemCode: item.itemCode,
        itemName: item.name,
        unitName: item.unitName,
        orderedQty: qty,
        receivedQty: 0,
        unitCost: Number(cost.toFixed(2)),
      });
    }

    const poId = editingPo?.id || makeEntityId('po');
    setPoSaving(true);
    let uploadedStoragePath: string | undefined;

    try {
      let attachmentMeta: Record<string, string> = {};
      if (poFile) {
        const uploaded = await uploadCouncilFile({
          file: poFile,
          folder: 'purchase-orders',
          recordId: poId,
        });
        uploadedStoragePath = uploaded.storagePath;
        attachmentMeta = {
          attachmentFileName: uploaded.fileName,
          attachmentStoragePath: uploaded.storagePath,
          attachmentUrl: uploaded.downloadUrl,
        };
      } else if (editingPo) {
        if (editingPo.attachmentFileName) attachmentMeta.attachmentFileName = editingPo.attachmentFileName;
        if (editingPo.attachmentStoragePath) attachmentMeta.attachmentStoragePath = editingPo.attachmentStoragePath;
        if (editingPo.attachmentUrl) attachmentMeta.attachmentUrl = editingPo.attachmentUrl;
      }

      const payload: Record<string, unknown> = {
        id: poId,
        poNumber: cleanPoNum.slice(0, 40),
        supplierId: supplier.id,
        supplierName: supplier.name,
        status: targetStatus,
        orderDate: poOrderDate,
        ...(poExpectedDate ? { expectedDeliveryDate: poExpectedDate } : {}),
        ...(poQuotationRef.trim() ? { quotationRef: poQuotationRef.trim().slice(0, 60) } : {}),
        ...(poSupplierRef.trim() ? { supplierReference: poSupplierRef.trim().slice(0, 60) } : {}),
        ...(poNotes.trim() ? { notes: poNotes.trim().slice(0, 400) } : {}),
        lines: builtLines,
        totalOrderedQty,
        totalReceivedQty: 0,
        totalAmount: Number(totalAmount.toFixed(2)),
        ...attachmentMeta,
        createdByUid: editingPo?.createdByUid || userProfile.uid,
        createdByName: editingPo?.createdByName || userProfile.fullName,
        isSample: false,
        orgId: 'council',
        updatedAt: serverTimestamp(),
      };

      if (editingPo) {
        await updateDoc(doc(db, 'purchaseOrders', poId), payload);
      } else {
        await setDoc(doc(db, 'purchaseOrders', poId), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }

      await recordAuditLog({
        action: editingPo ? 'PO_UPDATED' : 'PO_CREATED',
        module: 'suppliers',
        targetId: poId,
        targetLabel: cleanPoNum,
        referenceNo: cleanPoNum,
        details: `${editingPo ? 'Updated' : 'Created'} Purchase Order ${cleanPoNum} for ${supplier.name} (${targetStatus}, ${builtLines.length} line(s)).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        targetStatus === 'draft' ? 'PO Draft Saved' : 'PO Submitted for Approval',
        'success',
        `${cleanPoNum} (${supplier.name})`
      );
      setPoDrawerOpen(false);
    } catch (err) {
      await deleteStorageObjectSafe(uploadedStoragePath);
      setPoError(err instanceof Error ? err.message : 'Unable to save Purchase Order.');
    } finally {
      setPoSaving(false);
    }
  };

  const handleTransitionPoStatus = async (po: PurchaseOrder, nextStatus: PurchaseOrderStatus) => {
    if (!userProfile) return;
    try {
      const patch: Record<string, unknown> = {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      };
      if (nextStatus === 'approved') {
        patch.approvedByUid = userProfile.uid;
        patch.approvedByName = userProfile.fullName;
        patch.approvedAtIso = new Date().toISOString();
      }
      await updateDoc(doc(db, 'purchaseOrders', po.id), patch);
      await recordAuditLog({
        action: `PO_STATUS_${nextStatus.toUpperCase()}`,
        module: 'suppliers',
        targetId: po.id,
        targetLabel: po.poNumber,
        referenceNo: po.poNumber,
        details: `Updated PO ${po.poNumber} from ${po.status} to ${nextStatus}.`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });
      showToast('Purchase Order Updated', 'success', `${po.poNumber} is now ${PO_STATUS_META[nextStatus].label}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `purchaseOrders/${po.id}`);
    }
  };

  const openReceiveDrawer = (po: PurchaseOrder) => {
    const qtyMap: Record<string, string> = {};
    for (const l of po.lines) {
      qtyMap[l.itemId] = String(Math.max(0, l.orderedQty - l.receivedQty));
    }
    setReceiveTarget(po);
    setReceiveQuantities(qtyMap);
    setReceiveRefNo(generateMovementReference('GRN'));
    setReceiveDate(toIsoDateLocal(new Date(), tz));
    setReceiveNotes('');
    setReceiveFile(null);
    setReceiveFileName('');
    setReceiveIdempotencyKey(generateIdempotencyKey('po_receive'));
    setReceiveError(null);
  };

  const handleConfirmReceiveDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receiveTarget || !userProfile) return;
    setReceiveError(null);

    const linesToReceive: { itemId: string; quantity: number; unitCost?: number }[] = [];
    for (const line of receiveTarget.lines) {
      const qty = Number(receiveQuantities[line.itemId] || 0);
      if (qty > 0) {
        const outstanding = Math.max(0, line.orderedQty - line.receivedQty);
        if (qty > outstanding) {
          setReceiveError(
            `${line.itemName}: cannot receive ${qty} ${line.unitName}; outstanding quantity is ${outstanding}.`
          );
          return;
        }
        linesToReceive.push({
          itemId: line.itemId,
          quantity: qty,
          unitCost: line.unitCost,
        });
      }
    }

    if (linesToReceive.length === 0) {
      setReceiveError('Enter at least one positive quantity received.');
      return;
    }

    setReceiving(true);
    let uploadedStoragePath: string | undefined;
    try {
      let poStatus: 'uploaded' | 'pending' = receiveTarget.attachmentUrl ? 'uploaded' : 'pending';
      let poFileUrl = receiveTarget.attachmentUrl;
      let poStoragePath = receiveTarget.attachmentStoragePath;
      let poDocName = receiveTarget.attachmentFileName;
      let poMimeType: string | undefined;
      let poFileSize: number | undefined;

      if (receiveFile) {
        const uploaded = await uploadCouncilFile({
          file: receiveFile,
          folder: 'purchase-orders',
          recordId: receiveTarget.id,
        });
        uploadedStoragePath = uploaded.storagePath;
        poStatus = 'uploaded';
        poFileUrl = uploaded.downloadUrl;
        poStoragePath = uploaded.storagePath;
        poDocName = uploaded.fileName;
        poMimeType = uploaded.mimeType;
        poFileSize = uploaded.sizeBytes;
      }

      const result = await executeStockInTransaction({
        lines: linesToReceive,
        supplierId: receiveTarget.supplierId,
        supplierName: receiveTarget.supplierName,
        referenceNo: receiveRefNo,
        effectiveDate: receiveDate,
        notes: receiveNotes.trim() || `Received against ${receiveTarget.poNumber}`,
        poStatus,
        poNumber: receiveTarget.poNumber,
        poFileName: poDocName,
        poStoragePath,
        poFileUrl,
        poMimeType,
        poFileSize,
        purchaseOrderId: receiveTarget.id,
        updateItemCosts: canViewCosts,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
        idempotencyKey: receiveIdempotencyKey,
      });

      showToast(
        'Delivery Received Atomically',
        'success',
        `GRN ${result.referenceNo} posted against ${receiveTarget.poNumber}.`
      );
      setReceiveTarget(null);
    } catch (err) {
      await deleteStorageObjectSafe(uploadedStoragePath);
      setReceiveError(err instanceof Error ? err.message : 'Unable to record delivery.');
    } finally {
      setReceiving(false);
    }
  };

  // Suppliers CRUD
  const openCreateSupplierDrawer = () => {
    setEditingSupplier(null);
    setSupCode(generateSupplierCode(suppliers));
    setSupName('');
    setSupContact('');
    setSupPhone('');
    setSupEmail('');
    setSupTin('');
    setSupAddress('');
    setSupNotes('');
    setSupError(null);
    setSupDrawerOpen(true);
  };

  const openEditSupplierDrawer = (s: SupplierRecord) => {
    setEditingSupplier(s);
    setSupCode(s.code);
    setSupName(s.name);
    setSupContact(s.contactPerson || '');
    setSupPhone(s.phone || '');
    setSupEmail(s.email || '');
    setSupTin(s.tinNumber || '');
    setSupAddress(s.address || '');
    setSupNotes(s.notes || '');
    setSupError(null);
    setSupDrawerOpen(true);
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile) return;
    setSupError(null);
    const cleanName = supName.trim();
    const cleanCode = supCode.trim().toUpperCase();
    if (cleanName.length < 2 || cleanCode.length < 2) {
      setSupError('Supplier Name and Code must each be at least 2 characters.');
      return;
    }

    const supId = editingSupplier?.id || makeEntityId('sup');
    setSupSaving(true);
    try {
      const payload: Record<string, unknown> = {
        id: supId,
        name: cleanName.slice(0, 120),
        code: cleanCode.slice(0, 32),
        contactPerson: supContact.trim().slice(0, 100),
        phone: supPhone.trim().slice(0, 40),
        email: supEmail.trim().slice(0, 120),
        tinNumber: supTin.trim().slice(0, 40),
        address: supAddress.trim().slice(0, 240),
        notes: supNotes.trim().slice(0, 400),
        isActive: editingSupplier ? editingSupplier.isActive : true,
        isSample: false,
        orgId: 'council',
        updatedByUid: userProfile.uid,
        updatedAt: serverTimestamp(),
      };

      if (editingSupplier) {
        await updateDoc(doc(db, 'suppliers', supId), payload);
      } else {
        await setDoc(doc(db, 'suppliers', supId), {
          ...payload,
          createdByUid: userProfile.uid,
          createdAt: serverTimestamp(),
        });
      }

      await recordAuditLog({
        action: editingSupplier ? 'SUPPLIER_UPDATED' : 'SUPPLIER_CREATED',
        module: 'suppliers',
        targetId: supId,
        targetLabel: `${cleanCode} — ${cleanName}`,
        referenceNo: cleanCode,
        details: `${editingSupplier ? 'Updated' : 'Registered'} council supplier ${cleanName} (${cleanCode}).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        editingSupplier ? 'Supplier Updated' : 'Supplier Registered',
        'success',
        `${cleanCode} — ${cleanName}`
      );
      setSupDrawerOpen(false);
    } catch (err) {
      setSupError(err instanceof Error ? err.message : 'Unable to save supplier.');
    } finally {
      setSupSaving(false);
    }
  };

  const handleToggleSupplierActive = async (s: SupplierRecord) => {
    if (!userProfile) return;
    const nextActive = !s.isActive;
    try {
      await updateDoc(doc(db, 'suppliers', s.id), {
        isActive: nextActive,
        updatedByUid: userProfile.uid,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        action: nextActive ? 'SUPPLIER_RESTORED' : 'SUPPLIER_ARCHIVED',
        module: 'suppliers',
        targetId: s.id,
        targetLabel: s.name,
        referenceNo: s.code,
        details: `${nextActive ? 'Restored' : 'Archived'} supplier ${s.name} (${s.code}).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });
      showToast(
        nextActive ? 'Supplier Restored' : 'Supplier Archived',
        'info',
        s.name
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `suppliers/${s.id}`);
    }
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    if (activeTab === 'pos') {
      const rows = filteredPOs.map((po) => {
        const base: Record<string, string | number> = {
          'PO Number': po.poNumber,
          Supplier: po.supplierName,
          'Order Date': formatDate(po.orderDate, dateFmt, tz),
          'Expected Delivery': po.expectedDeliveryDate
            ? formatDate(po.expectedDeliveryDate, dateFmt, tz)
            : '—',
          'Ordered Qty': po.totalOrderedQty,
          'Received Qty': po.totalReceivedQty,
          'Outstanding Qty': Math.max(0, po.totalOrderedQty - po.totalReceivedQty),
          Status: PO_STATUS_META[po.status]?.label || po.status,
          'Quotation Ref': po.quotationRef || '—',
        };
        if (canViewCosts) {
          base[`Total (${appConfig.currencySymbol})`] = Number(po.totalAmount.toFixed(2));
        }
        return base;
      });
      exportRowsToFile(rows, 'Purchase Orders', 'purchase-orders', format, appConfig.councilName);
      showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} PO records exported.`);
    } else {
      const rows = filteredSuppliers.map((s) => ({
        Code: s.code,
        Name: s.name,
        Contact: s.contactPerson || '—',
        Phone: s.phone || '—',
        Email: s.email || '—',
        'TIN / GST': s.tinNumber || '—',
        Address: s.address || '—',
        Status: s.isActive ? 'Active' : 'Archived',
      }));
      exportRowsToFile(rows, 'Suppliers', 'suppliers', format, appConfig.councilName);
      showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} supplier records exported.`);
    }
  };

  const dummyCols: TableColumnOption[] = [];

  return (
    <div className="space-y-6">
      {/* Header & Tabs */}
      <div className="erp-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="erp-section-title">Purchase Orders &amp; Suppliers</h2>
            <p className="erp-caption mt-1">
              Manage approved council vendors, create Purchase Orders from low-stock alerts, track approvals, and post atomic partial or full deliveries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCreate && (
              <>
                <button
                  type="button"
                  onClick={openCreateSupplierDrawer}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Building2 className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
                  Add Supplier
                </button>
                <button
                  type="button"
                  onClick={() => openCreatePoDrawer()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F]"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                  New Purchase Order
                </button>
              </>
            )}
          </div>
        </div>

        {/* Low-stock Reorder Suggestion Strip */}
        {canCreate && lowStockReorderCandidates.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/75 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" strokeWidth={1.75} />
              <span>
                <strong className="font-semibold tabular-nums">
                  {lowStockReorderCandidates.length} item(s)
                </strong>{' '}
                are below reorder threshold or under 5 units remaining.
              </span>
            </div>
            <button
              type="button"
              onClick={() => openCreatePoDrawer(lowStockReorderCandidates)}
              className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100/60 dark:border-amber-800 dark:bg-slate-900 dark:text-amber-200"
            >
              Draft PO for Low-Stock Items
            </button>
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              setActiveTab('pos');
              setPage(1);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === 'pos'
                ? 'bg-[#17294B] text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.75} />
            Purchase Orders (<span className="tabular-nums">{purchaseOrders.length}</span>)
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('suppliers');
              setPage(1);
            }}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold ${
              activeTab === 'suppliers'
                ? 'bg-[#17294B] text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" strokeWidth={1.75} />
            Suppliers Directory (<span className="tabular-nums">{suppliers.length}</span>)
          </button>
        </div>
      </div>

      {/* Main Table Card */}
      <section className="erp-card overflow-hidden">
        <DataTableToolbar
          searchValue={searchTerm}
          onSearchChange={(val) => {
            setSearchTerm(val);
            setPage(1);
          }}
          searchPlaceholder={
            activeTab === 'pos'
              ? 'Search PO number, supplier, quotation ref, or item...'
              : 'Search supplier code, name, contact, or phone...'
          }
          filterChips={
            activeTab === 'suppliers'
              ? [
                  { id: 'active', label: 'Active', count: suppliers.filter((s) => s.isActive).length },
                  { id: 'archived', label: 'Archived', count: suppliers.filter((s) => !s.isActive).length },
                  { id: 'all', label: 'All', count: suppliers.length },
                ]
              : undefined
          }
          activeFilter={activeTab === 'suppliers' ? supplierFilter : undefined}
          onFilterChange={
            activeTab === 'suppliers'
              ? (id) => {
                  setSupplierFilter(id as 'all' | 'active' | 'archived');
                  setPage(1);
                }
              : undefined
          }
          columns={dummyCols.length > 0 ? dummyCols : undefined}
          onExport={canExport ? handleExport : undefined}
          extraControls={
            activeTab === 'pos' ? (
              <div className="flex flex-wrap items-center gap-2">
                <HistoryWindowControls olderState={poWindow} />
                <select
                  value={poStatusFilter}
                  onChange={(e) => {
                    setPoStatusFilter(e.target.value as 'all' | PurchaseOrderStatus);
                    setPage(1);
                  }}
                  aria-label="Filter POs by status"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">All PO Statuses</option>
                  <option value="draft">Draft</option>
                  <option value="pending_approval">Pending Approval</option>
                  <option value="approved">Approved</option>
                  <option value="ordered">Ordered</option>
                  <option value="partially_received">Partially Received</option>
                  <option value="received">Received</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            ) : undefined
          }
        />

        <div className="max-h-[580px] overflow-auto">
          {loading ? (
            <div className="space-y-2.5 p-6">
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
              ))}
            </div>
          ) : activeTab === 'pos' ? (
            pagedPOs.length === 0 ? (
              <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No purchase orders found. Create a Purchase Order or add a supplier to begin.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">PO No.</th>
                    <th className="px-4 py-3">Order Date</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3 text-right">Received / Ordered</th>
                    {canViewCosts && <th className="px-4 py-3 text-right">Total Value</th>}
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedPOs.map((po) => {
                    const meta = PO_STATUS_META[po.status] || PO_STATUS_META.draft;
                    const outstanding = Math.max(0, po.totalOrderedQty - po.totalReceivedQty);
                    const docUrl = resolveDocumentUrl({
                      storageUrl: po.attachmentUrl,
                      legacyDataUrl: po.attachmentDataUrl,
                    });
                    const canReceive =
                      canReceiveStock &&
                      (po.status === 'approved' ||
                        po.status === 'ordered' ||
                        po.status === 'partially_received') &&
                      outstanding > 0;

                    const rowActions: RowActionItem[] = [
                      {
                        label: 'View PO Details',
                        icon: <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        onClick: () => setDetailPo(po),
                      },
                      {
                        label: 'Preview PO Attachment',
                        icon: <Download className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !docUrl,
                        onClick: () =>
                          docUrl &&
                          setPreviewDoc({
                            title: `PO Document — ${po.poNumber}`,
                            fileName: po.attachmentFileName || po.poNumber,
                            url: docUrl,
                          }),
                      },
                      {
                        label: 'Edit Draft PO',
                        icon: <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !(po.status === 'draft' && (canEdit || canCreate)),
                        onClick: () => openEditPoDrawer(po),
                      },
                      {
                        label: 'Submit for Approval',
                        icon: <Send className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !(po.status === 'draft' && (canEdit || canCreate)),
                        tone: 'accent',
                        onClick: () => void handleTransitionPoStatus(po, 'pending_approval'),
                      },
                      {
                        label: 'Approve Purchase Order',
                        icon: <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !(po.status === 'pending_approval' && canApprovePO),
                        tone: 'accent',
                        onClick: () => void handleTransitionPoStatus(po, 'approved'),
                      },
                      {
                        label: 'Mark as Ordered with Vendor',
                        icon: <Send className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !(po.status === 'approved' && (canEdit || canCreate)),
                        onClick: () => void handleTransitionPoStatus(po, 'ordered'),
                      },
                      {
                        label: 'Receive Delivery (Stock In)',
                        icon: <PackageCheck className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !canReceive,
                        tone: 'accent',
                        onClick: () => openReceiveDrawer(po),
                      },
                      {
                        label: 'Cancel Purchase Order',
                        icon: <Ban className="h-3.5 w-3.5" strokeWidth={1.75} />,
                        hidden: !(
                          (po.status === 'draft' ||
                            po.status === 'pending_approval' ||
                            po.status === 'approved') &&
                          (canEdit || canApprovePO)
                        ),
                        tone: 'danger',
                        onClick: () => void handleTransitionPoStatus(po, 'cancelled'),
                      },
                    ];

                    return (
                      <tr key={po.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => setDetailPo(po)}
                            className="font-mono font-semibold text-[#17294B] hover:text-[#009C91] hover:underline dark:text-teal-400"
                          >
                            {po.poNumber}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatDate(po.orderDate, dateFmt, tz)}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {po.supplierName}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {po.lines.length} line(s)
                            {po.quotationRef ? ` · Quote: ${po.quotationRef}` : ''}
                          </p>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono tabular-nums">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {po.totalReceivedQty}
                          </span>{' '}
                          / {po.totalOrderedQty}
                          {outstanding > 0 && po.status !== 'cancelled' && (
                            <span className="block text-[11px] text-amber-700 dark:text-amber-400">
                              {outstanding} outstanding
                            </span>
                          )}
                        </td>
                        {canViewCosts && (
                          <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono font-semibold tabular-nums">
                            {formatCurrency(
                              po.totalAmount,
                              appConfig.currencySymbol,
                              appConfig.currencyPosition
                            )}
                          </td>
                        )}
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <StatusPill tone={meta.tone} label={meta.label} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <RowActionMenu items={rowActions} ariaLabel={`Actions for ${po.poNumber}`} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )
          ) : pagedSuppliers.length === 0 ? (
            <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
              No suppliers match your filter. Click &quot;Add Supplier&quot; to register a vendor.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Supplier Name</th>
                  <th className="px-4 py-3">Contact Person</th>
                  <th className="px-4 py-3">Phone / Email</th>
                  <th className="px-4 py-3">TIN / Tax Ref</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {pagedSuppliers.map((sup) => {
                  const rowActions: RowActionItem[] = [
                    {
                      label: 'Edit Supplier',
                      icon: <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !canEdit,
                      onClick: () => openEditSupplierDrawer(sup),
                    },
                    {
                      label: sup.isActive ? 'Archive Supplier' : 'Restore Supplier',
                      icon: sup.isActive ? (
                        <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                      ) : (
                        <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                      ),
                      hidden: !canArchive,
                      tone: sup.isActive ? 'danger' : 'accent',
                      onClick: () => void handleToggleSupplierActive(sup),
                    },
                  ];
                  return (
                    <tr key={sup.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono font-semibold text-[#17294B] dark:text-teal-400">
                        {sup.code}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{sup.name}</p>
                        {sup.address && (
                          <p className="text-[11px] text-slate-500">{sup.address}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-slate-700 dark:text-slate-300">
                        {sup.contactPerson || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-mono text-slate-700 dark:text-slate-300">
                          {sup.phone || '—'}
                        </p>
                        {sup.email && <p className="text-[11px] text-slate-500">{sup.email}</p>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-slate-600 dark:text-slate-300">
                        {sup.tinNumber || '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <StatusPill
                          tone={sup.isActive ? 'success' : 'neutral'}
                          label={sup.isActive ? 'Active' : 'Archived'}
                        />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <RowActionMenu items={rowActions} ariaLabel={`Actions for ${sup.name}`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <PaginationBar
          totalItems={totalItemsInView}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </section>

      {/* Create / Edit Purchase Order Drawer */}
      <SideDrawer
        isOpen={poDrawerOpen}
        onClose={() => setPoDrawerOpen(false)}
        title={editingPo ? `Edit PO ${editingPo.poNumber}` : 'Create Purchase Order'}
        subtitle="New POs start as Draft or Pending Approval and are never marked received until delivery arrives."
        size="xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setPoDrawerOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={poSaving}
              onClick={() => void handleSavePO('draft')}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={poSaving}
              onClick={() => void handleSavePO('pending_approval')}
              className="rounded-lg bg-[#17294B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
            >
              {poSaving ? 'Saving...' : 'Submit PO for Approval'}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          {poError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
              <p>{poError}</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                PO Number *
              </label>
              <input
                type="text"
                required
                value={poNumber}
                onChange={(e) => setPoNumber(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Supplier *
              </label>
              <select
                required
                value={poSupplierId}
                onChange={(e) => setPoSupplierId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Select supplier...</option>
                {activeSuppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Order Date *
              </label>
              <input
                type="date"
                required
                value={poOrderDate}
                onChange={(e) => setPoOrderDate(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Expected Delivery
              </label>
              <input
                type="date"
                value={poExpectedDate}
                onChange={(e) => setPoExpectedDate(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Quotation Reference
              </label>
              <input
                type="text"
                value={poQuotationRef}
                onChange={(e) => setPoQuotationRef(e.target.value)}
                placeholder="QUO-2026-..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Vendor Ref / Proforma
              </label>
              <input
                type="text"
                value={poSupplierRef}
                onChange={(e) => setPoSupplierRef(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="mb-3 flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                PO Line Items ({poLines.length} / {MAX_VOUCHER_LINES})
              </h4>
              <button
                type="button"
                disabled={poLines.length >= MAX_VOUCHER_LINES}
                onClick={() =>
                  setPoLines((prev) => [
                    ...prev,
                    {
                      key: `po_l_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
                      itemId: '',
                      orderedQty: '1',
                      unitCost: '0',
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#17294B] hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-teal-400"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                Add Line
              </button>
            </div>

            <div className="space-y-3">
              {poLines.map((line) => (
                <div
                  key={line.key}
                  className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950 sm:grid-cols-12 sm:items-end"
                >
                  <div className="sm:col-span-6">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Catalogue Item *
                    </label>
                    <select
                      value={line.itemId}
                      onChange={(e) => {
                        const found = activeItems.find((i) => i.id === e.target.value);
                        setPoLines((prev) =>
                          prev.map((l) =>
                            l.key === line.key
                              ? {
                                  ...l,
                                  itemId: e.target.value,
                                  unitCost:
                                    found && found.unitCost !== undefined
                                      ? String(found.unitCost)
                                      : l.unitCost,
                                }
                              : l
                          )
                        );
                      }}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="">Select item...</option>
                      {activeItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.itemCode} — {it.name} ({it.currentQty} {it.unitName})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Qty *
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={line.orderedQty}
                      onChange={(e) =>
                        setPoLines((prev) =>
                          prev.map((l) => (l.key === line.key ? { ...l, orderedQty: e.target.value } : l))
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Unit Price ({appConfig.currencySymbol})
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={line.unitCost}
                      onChange={(e) =>
                        setPoLines((prev) =>
                          prev.map((l) => (l.key === line.key ? { ...l, unitCost: e.target.value } : l))
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-right font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>

                  <div className="flex justify-end sm:col-span-1">
                    <button
                      type="button"
                      disabled={poLines.length === 1}
                      onClick={() => setPoLines((prev) => prev.filter((l) => l.key !== line.key))}
                      className="rounded-lg border border-slate-200 bg-white p-2 text-slate-400 hover:text-red-600 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Attach Quotation / PO PDF (Optional)
              </label>
              <label className="mt-1.5 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <Upload className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
                <span>{poFileName || 'Choose Attachment'}</span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                      validateUploadFile(f);
                      setPoFile(f);
                      setPoFileName(f.name);
                      setPoError(null);
                    } catch (err) {
                      setPoError(err instanceof Error ? err.message : 'Invalid file');
                    }
                  }}
                  className="sr-only"
                />
              </label>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Procurement Remarks
              </label>
              <input
                type="text"
                value={poNotes}
                onChange={(e) => setPoNotes(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
        </div>
      </SideDrawer>

      {/* PO Detail Drawer */}
      <SideDrawer
        isOpen={Boolean(detailPo)}
        onClose={() => setDetailPo(null)}
        title={detailPo ? `Purchase Order ${detailPo.poNumber}` : 'Purchase Order'}
        subtitle={detailPo ? `${detailPo.supplierName} · Ordered ${formatDate(detailPo.orderDate, dateFmt, tz)}` : undefined}
        size="lg"
        footer={
          detailPo ? (
            <>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <Printer className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
                Print PO Summary
              </button>
              <button
                type="button"
                onClick={() => setDetailPo(null)}
                className="rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F]"
              >
                Close
              </button>
            </>
          ) : undefined
        }
      >
        {detailPo && (
          <div className="space-y-5 text-xs">
            {/* Procurement Lifecycle Stepper */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Procurement Lifecycle
                </p>
                {detailPo.status === 'cancelled' && (
                  <StatusPill tone="danger" label="Cancelled" />
                )}
              </div>
              {(() => {
                const steps: { key: PurchaseOrderStatus; label: string }[] = [
                  { key: 'draft', label: 'Draft' },
                  { key: 'pending_approval', label: 'Approval' },
                  { key: 'approved', label: 'Approved' },
                  { key: 'ordered', label: 'Ordered' },
                  { key: 'partially_received', label: 'Partial' },
                  { key: 'received', label: 'Received' },
                ];
                const orderIdx = steps.findIndex((s) => s.key === detailPo.status);
                return (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {steps.map((st, idx) => {
                      const reached = detailPo.status !== 'cancelled' && orderIdx >= idx;
                      const current = detailPo.status === st.key;
                      return (
                        <div
                          key={st.key}
                          className={`rounded-lg border px-2 py-2 text-center transition-colors ${
                            current
                              ? 'border-[#009C91] bg-teal-50/70 text-[#17294B] dark:border-[#009C91] dark:bg-teal-950/40 dark:text-teal-200'
                              : reached
                                ? 'border-emerald-200 bg-emerald-50/50 text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-300'
                                : 'border-slate-200 bg-slate-50/60 text-slate-400 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-500'
                          }`}
                        >
                          <span className="block font-mono text-[10px] font-bold">
                            {idx + 1}
                          </span>
                          <span className="mt-0.5 block text-[11px] font-semibold">
                            {st.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
              <div>
                <p className="text-slate-500">Status</p>
                <div className="mt-1">
                  <StatusPill
                    tone={(PO_STATUS_META[detailPo.status] || PO_STATUS_META.draft).tone}
                    label={(PO_STATUS_META[detailPo.status] || PO_STATUS_META.draft).label}
                  />
                </div>
              </div>
              <div>
                <p className="text-slate-500">Delivery Progress</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {detailPo.totalReceivedQty} / {detailPo.totalOrderedQty} units received
                </p>
              </div>
              {detailPo.approvedByName && (
                <div>
                  <p className="text-slate-500">Approved By</p>
                  <p className="mt-1 font-semibold">{detailPo.approvedByName}</p>
                </div>
              )}
              {detailPo.expectedDeliveryDate && (
                <div>
                  <p className="text-slate-500">Expected Delivery</p>
                  <p className="mt-1 font-mono font-semibold">
                    {formatDate(detailPo.expectedDeliveryDate, dateFmt, tz)}
                  </p>
                </div>
              )}
              {canViewCosts && (
                <div>
                  <p className="text-slate-500">PO Total</p>
                  <p className="mt-1 font-mono font-semibold">
                    {formatCurrency(
                      detailPo.totalAmount,
                      appConfig.currencySymbol,
                      appConfig.currencyPosition
                    )}
                  </p>
                </div>
              )}
              {detailPo.notes && (
                <div className="col-span-2">
                  <p className="text-slate-500">Notes</p>
                  <p className="mt-1 text-slate-700 dark:text-slate-300">{detailPo.notes}</p>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-start text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-800">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-end">Ordered</th>
                    <th className="px-3 py-2 text-end">Received</th>
                    <th className="px-3 py-2 text-end">Outstanding</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {detailPo.lines.map((l) => (
                    <tr key={l.itemId}>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailPo(null);
                            onViewItem(l.itemId);
                          }}
                          className="font-medium text-[#17294B] hover:underline dark:text-teal-400"
                        >
                          {l.itemCode} — {l.itemName}
                        </button>
                      </td>
                      <td className="px-3 py-2 text-end font-mono tabular-nums">
                        {l.orderedQty} {l.unitName}
                      </td>
                      <td className="px-3 py-2 text-end font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {l.receivedQty}
                      </td>
                      <td className="px-3 py-2 text-end font-mono font-semibold tabular-nums">
                        {Math.max(0, l.orderedQty - l.receivedQty)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </SideDrawer>

      {/* Receive Delivery Drawer */}
      <SideDrawer
        isOpen={Boolean(receiveTarget)}
        onClose={() => setReceiveTarget(null)}
        title={receiveTarget ? `Receive Delivery — ${receiveTarget.poNumber}` : 'Receive Delivery'}
        subtitle={
          receiveTarget ? `Supplier: ${receiveTarget.supplierName}` : undefined
        }
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setReceiveTarget(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="receive-po-delivery-form"
              disabled={receiving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
            >
              <PackageCheck className="h-4 w-4" strokeWidth={1.75} />
              {receiving ? 'Posting Receipt...' : 'Post Atomic Delivery'}
            </button>
          </>
        }
      >
        {receiveTarget && (
          <form id="receive-po-delivery-form" onSubmit={handleConfirmReceiveDelivery} className="space-y-5">
            {receiveError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                <p>{receiveError}</p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Delivery / GRN Ref *
                </label>
                <input
                  type="text"
                  required
                  value={receiveRefNo}
                  onChange={(e) => setReceiveRefNo(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Received Date *
                </label>
                <input
                  type="date"
                  required
                  value={receiveDate}
                  onChange={(e) => setReceiveDate(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="space-y-2.5">
              {receiveTarget.lines.map((l) => {
                const outstanding = Math.max(0, l.orderedQty - l.receivedQty);
                return (
                  <div
                    key={l.itemId}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-950"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {l.itemCode} — {l.itemName}
                      </p>
                      <p className="mt-0.5 text-slate-500">
                        Ordered: {l.orderedQty} · Already Received: {l.receivedQty} · Outstanding:{' '}
                        <strong>{outstanding} {l.unitName}</strong>
                      </p>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={outstanding}
                      disabled={outstanding <= 0}
                      value={receiveQuantities[l.itemId] ?? '0'}
                      onChange={(e) =>
                        setReceiveQuantities((prev) => ({ ...prev, [l.itemId]: e.target.value }))
                      }
                      aria-label={`Receive qty for ${l.itemName}`}
                      className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-right font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                );
              })}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Upload Delivery Note / PO Scan (Optional)
              </label>
              <label className="mt-1.5 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <Upload className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
                <span>{receiveFileName || 'Choose PO / Delivery Note'}</span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.xls,.xlsx,image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                      validateUploadFile(f);
                      setReceiveFile(f);
                      setReceiveFileName(f.name);
                      setReceiveError(null);
                    } catch (err) {
                      setReceiveError(err instanceof Error ? err.message : 'Invalid file');
                    }
                  }}
                  className="sr-only"
                />
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Delivery Notes
              </label>
              <input
                type="text"
                value={receiveNotes}
                onChange={(e) => setReceiveNotes(e.target.value)}
                placeholder="Condition of goods, invoice number..."
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </form>
        )}
      </SideDrawer>

      {/* Add / Edit Supplier Drawer */}
      <SideDrawer
        isOpen={supDrawerOpen}
        onClose={() => setSupDrawerOpen(false)}
        title={editingSupplier ? 'Edit Supplier' : 'Register Council Supplier'}
        subtitle="Suppliers can be archived when inactive and are never permanently deleted."
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setSupDrawerOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="supplier-form"
              disabled={supSaving}
              className="rounded-lg bg-[#17294B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
            >
              {supSaving ? 'Saving...' : editingSupplier ? 'Save Supplier' : 'Register Supplier'}
            </button>
          </>
        }
      >
        <form id="supplier-form" onSubmit={handleSaveSupplier} className="space-y-4">
          {supError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
              <p>{supError}</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Code *
              </label>
              <input
                type="text"
                required
                value={supCode}
                onChange={(e) => setSupCode(e.target.value.toUpperCase())}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Vendor / Company Name *
              </label>
              <input
                type="text"
                required
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Contact Person
              </label>
              <input
                type="text"
                value={supContact}
                onChange={(e) => setSupContact(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                TIN / MIRA Registration
              </label>
              <input
                type="text"
                value={supTin}
                onChange={(e) => setSupTin(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Phone
              </label>
              <input
                type="text"
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                placeholder="+960 330-0000"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Email
              </label>
              <input
                type="email"
                value={supEmail}
                onChange={(e) => setSupEmail(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Island / Street Address
            </label>
            <input
              type="text"
              value={supAddress}
              onChange={(e) => setSupAddress(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Notes
            </label>
            <textarea
              rows={2}
              value={supNotes}
              onChange={(e) => setSupNotes(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
        </form>
      </SideDrawer>

      {/* Document Preview Modal */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold">{previewDoc.title}</h3>
                <p className="truncate text-xs text-slate-500">{previewDoc.fileName}</p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewDoc.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  download={previewDoc.fileName}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#20385F]"
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Open / Download
                </a>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
              {/\.(png|jpg|jpeg|webp)(\?|$)/i.test(previewDoc.fileName) ||
              previewDoc.url.startsWith('data:image/') ? (
                <img
                  src={previewDoc.url}
                  alt={previewDoc.fileName}
                  className="mx-auto max-h-[70vh] w-auto object-contain"
                />
              ) : (
                <iframe
                  title={previewDoc.fileName}
                  src={previewDoc.url}
                  className="h-[68vh] w-full rounded border-0 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
