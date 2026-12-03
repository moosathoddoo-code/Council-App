import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardList,
  Plus,
  Trash2,
  Upload,
  FileText,
  Eye,
  CheckCircle2,
  Clock,
  XCircle,
  AlertCircle,
  Download,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase/client';
import { recordAuditLog } from '@/src/firebase/seedService';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import { normalizeRoleId } from '@/src/config/defaultRoles';
import {
  exportRowsToFile,
  formatCurrency,
  formatDate,
  isDateWithinRange,
} from '@/src/utils/dateFormat';
import { readDocumentToDataUrl } from '@/src/utils/fileAttachment';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { RowActionMenu, type RowActionItem } from '@/src/components/common/RowActionMenu';
import { SideDrawer } from '@/src/components/common/SideDrawer';
import { StatusPill, type StatusPillTone } from '@/src/components/common/StatusBadge';
import type {
  ItemWithCost,
  StockRequest,
  StockRequestStatus,
  UserDirectoryEntry,
} from '@/src/types/inventory';

interface RequestLine {
  key: string;
  itemId: string;
  quantity: string;
}

interface StockRequestsViewProps {
  items: ItemWithCost[];
  requests: StockRequest[];
  registeredUsers: UserDirectoryEntry[];
  loading: boolean;
  onViewItem: (itemId: string) => void;
}

const REQUEST_DEPARTMENTS = [
  { id: 'dept_finance', name: 'Finance' },
  { id: 'dept_municipal', name: 'Municipal' },
  { id: 'dept_hr', name: 'HR' },
  { id: 'dept_admin', name: 'Admin' },
] as const;

function resolveDefaultDepartmentId(deptId?: string, deptName?: string): string {
  const combined = `${deptId || ''} ${deptName || ''}`.toLowerCase();
  if (combined.includes('finance')) return 'dept_finance';
  if (combined.includes('municipal') || combined.includes('works')) return 'dept_municipal';
  if (combined.includes('hr') || combined.includes('human')) return 'dept_hr';
  return 'dept_admin';
}

function generateRequestNo(requests: StockRequest[]): string {
  const year = new Date().getFullYear();
  return `REQ-${year}-${String(requests.length + 1).padStart(3, '0')}`;
}

function getRequestFormStatus(r: StockRequest): 'uploaded' | 'pending' {
  return r.formStatus === 'uploaded' || Boolean(r.formFileDataUrl) ? 'uploaded' : 'pending';
}

const STATUS_META: Record<StockRequestStatus, { label: string; tone: StatusPillTone }> = {
  submitted: { label: 'Submitted', tone: 'neutral' },
  section_approved: { label: 'Section Approved', tone: 'warning' },
  secretary_approved: { label: 'Asst. Exec. Approved', tone: 'warning' },
  president_approved: { label: 'Executive Approved', tone: 'success' },
  issued: { label: 'Issued', tone: 'success' },
  completed: { label: 'Completed', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
};

export function StockRequestsView({
  items,
  requests,
  registeredUsers,
  loading,
}: StockRequestsViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { showToast } = useToast();

  const isAdmin = userProfile?.role === 'administrator';
  const canViewAll = hasPermission('requests', 'viewAll');
  const canCreate = hasPermission('requests', 'create');
  const canEdit = hasPermission('requests', 'edit');
  const canApprove = hasPermission('requests', 'approve');
  const canApproveHighValue = hasPermission('requests', 'approveHighValue');
  const canExport = hasPermission('requests', 'export');
  const canViewCosts =
    hasPermission('inventory', 'viewCosts') || hasPermission('reports', 'viewFinancial');

  const activeItems = useMemo(
    () => items.filter((i) => !i.isArchived).sort((a, b) => a.name.localeCompare(b.name)),
    [items]
  );

  const selectableUsers = useMemo(() => {
    const map = new Map<string, { uid: string; fullName: string; departmentName: string }>();
    registeredUsers
      .filter((u) => u.status === 'active')
      .forEach((u) => {
        map.set(u.uid, {
          uid: u.uid,
          fullName: u.fullName,
          departmentName: u.departmentName,
        });
      });
    if (userProfile && !map.has(userProfile.uid)) {
      map.set(userProfile.uid, {
        uid: userProfile.uid,
        fullName: userProfile.fullName,
        departmentName: userProfile.departmentName,
      });
    }
    return Array.from(map.values()).sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [registeredUsers, userProfile]);

  // New request form state
  const [requestNo, setRequestNo] = useState(() => generateRequestNo(requests));
  const [departmentId, setDepartmentId] = useState(() =>
    resolveDefaultDepartmentId(userProfile?.departmentId, userProfile?.departmentName)
  );
  const [requestedByUid, setRequestedByUid] = useState(() => userProfile?.uid || '');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<RequestLine[]>([
    { key: 'req_line_1', itemId: '', quantity: '1' },
  ]);
  const [formFileName, setFormFileName] = useState('');
  const [formFileDataUrl, setFormFileDataUrl] = useState('');
  const [formReading, setFormReading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!requestedByUid || !selectableUsers.some((u) => u.uid === requestedByUid)) {
      if (userProfile?.uid && selectableUsers.some((u) => u.uid === userProfile.uid)) {
        setRequestedByUid(userProfile.uid);
      } else if (selectableUsers.length > 0) {
        setRequestedByUid(selectableUsers[0].uid);
      }
    }
  }, [requestedByUid, selectableUsers, userProfile?.uid]);

  // Filters & Pagination
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | StockRequestStatus>('all');
  const [formStatusFilter, setFormStatusFilter] = useState<'all' | 'uploaded' | 'pending'>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDateFilter, setToDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    date: true,
    requestNo: true,
    requester: true,
    items: true,
    councilForm: true,
    status: true,
  });

  // Modals & Drawer
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    fileName: string;
    dataUrl: string;
  } | null>(null);
  const [attachTarget, setAttachTarget] = useState<StockRequest | null>(null);
  const [attachFileName, setAttachFileName] = useState('');
  const [attachDataUrl, setAttachDataUrl] = useState('');
  const [attachError, setAttachError] = useState<string | null>(null);
  const [attachSaving, setAttachSaving] = useState(false);
  const [busyRequestId, setBusyRequestId] = useState<string | null>(null);

  const baseRequests = useMemo(() => {
    if (!userProfile) return [];
    return requests.filter((r) => {
      if (isAdmin || canViewAll) return true;
      return r.requestedByUid === userProfile.uid || r.createdByUid === userProfile.uid;
    });
  }, [requests, userProfile, isAdmin, canViewAll]);

  const visibleRequests = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return baseRequests
      .filter((r) => {
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (formStatusFilter !== 'all' && getRequestFormStatus(r) !== formStatusFilter) {
          return false;
        }
        if (fromDate || toDateFilter) {
          if (!isDateWithinRange(r.createdAt, fromDate, toDateFilter)) return false;
        }
        if (q) {
          const hit =
            r.requestNo.toLowerCase().includes(q) ||
            r.departmentName.toLowerCase().includes(q) ||
            r.requestedByName.toLowerCase().includes(q) ||
            (r.itemsSummary || '').toLowerCase().includes(q) ||
            (r.notes || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      });
  }, [baseRequests, searchTerm, statusFilter, formStatusFilter, fromDate, toDateFilter]);

  const totalPages = Math.max(1, Math.ceil(visibleRequests.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedRequests = useMemo(
    () => visibleRequests.slice((safePage - 1) * pageSize, safePage * pageSize),
    [visibleRequests, safePage, pageSize]
  );

  const columns: TableColumnOption[] = [
    { key: 'date', label: 'Date', visible: visibleColumns.date },
    { key: 'requestNo', label: 'Request No', visible: visibleColumns.requestNo },
    { key: 'requester', label: 'Department & Staff', visible: visibleColumns.requester },
    { key: 'items', label: 'Requested Items', visible: visibleColumns.items },
    { key: 'councilForm', label: 'Filled Council Form', visible: visibleColumns.councilForm },
    { key: 'status', label: 'Status', visible: visibleColumns.status },
  ];

  const handleToggleColumn = (key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAddLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: `req_line_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        itemId: '',
        quantity: '1',
      },
    ]);
  };

  const handleRemoveLine = (key: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== key) : prev));
  };

  const handleLineChange = (key: string, patch: Partial<RequestLine>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const handleSelectCouncilForm = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    setFormReading(true);
    try {
      const { fileName, dataUrl } = await readDocumentToDataUrl(file, 'council request form');
      setFormFileName(fileName);
      setFormFileDataUrl(dataUrl);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to read the selected form file.');
    } finally {
      setFormReading(false);
    }
  };

  const handleResetForm = () => {
    setFormError(null);
    setLines([{ key: `req_line_${Date.now()}`, itemId: '', quantity: '1' }]);
    setNotes('');
    setFormFileName('');
    setFormFileDataUrl('');
    if (userProfile?.uid) setRequestedByUid(userProfile.uid);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!userProfile) return;

    const cleanReqNo = requestNo.trim() || generateRequestNo(requests);
    if (cleanReqNo.length < 2) {
      setFormError('Please enter a valid request reference number.');
      return;
    }

    if (lines.some((l) => !l.itemId)) {
      setFormError('Please select an inventory item on every line or remove blank rows.');
      return;
    }

    const seen = new Set<string>();
    let estimatedTotal = 0;
    const summaryParts: string[] = [];

    for (const line of lines) {
      if (seen.has(line.itemId)) {
        setFormError('Each item should appear only once per request. Combine quantities on one line.');
        return;
      }
      seen.add(line.itemId);
      const qty = Number(line.quantity);
      if (!Number.isFinite(qty) || qty <= 0) {
        setFormError('Requested quantity must be greater than zero.');
        return;
      }
      const item = activeItems.find((i) => i.id === line.itemId);
      if (!item) {
        setFormError('One of the selected items is no longer active.');
        return;
      }
      estimatedTotal += (item.unitCost ?? 0) * qty;
      summaryParts.push(`${item.name} (${qty} ${item.unitName})`);
    }

    const deptObj =
      REQUEST_DEPARTMENTS.find((d) => d.id === departmentId) ?? REQUEST_DEPARTMENTS[0];
    const chosenDeptId = deptObj.id;
    const chosenDeptName = deptObj.name;

    const requester = selectableUsers.find((u) => u.uid === requestedByUid);
    if (!requester) {
      setFormError('Please select a registered user in Requested By.');
      return;
    }

    const hasForm = Boolean(formFileDataUrl);
    const formStatus: 'uploaded' | 'pending' = hasForm ? 'uploaded' : 'pending';
    const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    setSubmitting(true);
    try {
      await setDoc(doc(db, 'stockRequests', reqId), {
        id: reqId,
        requestNo: cleanReqNo.slice(0, 40),
        departmentId: chosenDeptId.slice(0, 64),
        departmentName: chosenDeptName.slice(0, 100),
        requestedByUid: requester.uid,
        requestedByName: requester.fullName.slice(0, 100),
        createdByUid: userProfile.uid,
        status: 'submitted',
        totalEstimatedValue: Number(estimatedTotal.toFixed(2)),
        itemCount: lines.length,
        itemsSummary: summaryParts.join(', ').slice(0, 500),
        ...(notes.trim() ? { notes: notes.trim().slice(0, 400) } : {}),
        formStatus,
        ...(hasForm ? { formFileName: formFileName.slice(0, 140), formFileDataUrl } : {}),
        isSample: false,
        orgId: 'council',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        action: 'STOCK_REQUEST_CREATED',
        module: 'requests',
        targetId: reqId,
        targetLabel: cleanReqNo,
        details: `Submitted stock request ${cleanReqNo} for ${chosenDeptName} requested by ${requester.fullName} (${lines.length} item line(s); Filled Council Form: ${
          hasForm ? `Uploaded (${formFileName})` : 'Pending'
        }).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        'Stock Request Submitted',
        hasForm ? 'success' : 'warning',
        hasForm
          ? `${cleanReqNo} submitted with filled council request form attached.`
          : `${cleanReqNo} submitted. Filled council form is marked Pending until uploaded.`
      );

      handleResetForm();
      setRequestNo(`REQ-${new Date().getFullYear()}-${String(requests.length + 2).padStart(3, '0')}`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to submit stock request.');
    } finally {
      setSubmitting(false);
    }
  };

  const openAttachFormModal = (req: StockRequest) => {
    setAttachTarget(req);
    setAttachFileName('');
    setAttachDataUrl('');
    setAttachError(null);
  };

  const handleSelectAttachFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAttachError(null);
    try {
      const { fileName, dataUrl } = await readDocumentToDataUrl(file, 'council request form');
      setAttachFileName(fileName);
      setAttachDataUrl(dataUrl);
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Unable to load selected file.');
    }
  };

  const handleSaveAttachedForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attachTarget || !userProfile) return;
    if (!attachDataUrl) {
      setAttachError('Please select a filled council request form (PDF or image) to upload.');
      return;
    }
    setAttachSaving(true);
    setAttachError(null);
    try {
      await updateDoc(doc(db, 'stockRequests', attachTarget.id), {
        formStatus: 'uploaded',
        formFileName: attachFileName.slice(0, 140),
        formFileDataUrl: attachDataUrl,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        action: 'REQUEST_FORM_UPLOADED',
        module: 'requests',
        targetId: attachTarget.id,
        targetLabel: attachTarget.requestNo,
        details: `Uploaded filled council request form (${attachFileName}) for ${attachTarget.requestNo}.`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        'Council Form Uploaded',
        'success',
        `Filled form attached to ${attachTarget.requestNo}.`
      );
      setAttachTarget(null);
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Unable to save filled form.');
    } finally {
      setAttachSaving(false);
    }
  };

  const handleTransitionStatus = async (req: StockRequest, nextStatus: StockRequestStatus) => {
    if (!userProfile) return;
    setBusyRequestId(req.id);
    try {
      await updateDoc(doc(db, 'stockRequests', req.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        action: 'STOCK_REQUEST_UPDATED',
        module: 'requests',
        targetId: req.id,
        targetLabel: req.requestNo,
        details: `Changed status of ${req.requestNo} from ${req.status} to ${nextStatus}.`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });
      showToast(
        'Request Updated',
        nextStatus === 'rejected' ? 'warning' : 'success',
        `${req.requestNo} marked as ${STATUS_META[nextStatus].label}.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stockRequests/${req.id}`);
    } finally {
      setBusyRequestId(null);
    }
  };

  const getNextApprovalStatus = (req: StockRequest): StockRequestStatus | null => {
    if (!canApprove) return null;
    const resolvedRole = normalizeRoleId(userProfile?.role);
    const isHighValue = req.totalEstimatedValue >= appConfig.highValueThreshold;
    if (req.status === 'submitted') {
      if (resolvedRole === 'council_executive' && canApproveHighValue) return 'president_approved';
      if (resolvedRole === 'assistant_council_executive' || isAdmin) {
        return 'secretary_approved';
      }
      return 'section_approved';
    }
    if (req.status === 'section_approved') {
      if (resolvedRole === 'council_executive' && canApproveHighValue) return 'president_approved';
      if (resolvedRole === 'assistant_council_executive' || isAdmin) return 'secretary_approved';
    }
    if (req.status === 'secretary_approved' && isHighValue && canApproveHighValue) {
      return 'president_approved';
    }
    return null;
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    const rows = visibleRequests.map((r) => {
      const base: Record<string, string | number> = {
        Date: formatDate(r.createdAt),
        'Request No': r.requestNo,
        Department: r.departmentName,
        'Requested By': r.requestedByName,
        'Item Lines': r.itemCount,
        Items: r.itemsSummary || '—',
        'Filled Council Form':
          getRequestFormStatus(r) === 'uploaded'
            ? `Uploaded (${r.formFileName || 'Form'})`
            : 'Pending',
        Status: STATUS_META[r.status]?.label || r.status,
        Notes: r.notes || '',
      };
      if (canViewCosts) {
        base[`Est. Value (${appConfig.currencySymbol})`] = Number(
          (r.totalEstimatedValue || 0).toFixed(2)
        );
      }
      return base;
    });
    exportRowsToFile(rows, 'Stock Requests', 'stock-requests', format, appConfig.councilName);
    showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} request records exported.`);
  };

  const pendingFormCount = useMemo(
    () => baseRequests.filter((r) => getRequestFormStatus(r) === 'pending').length,
    [baseRequests]
  );
  const uploadedFormCount = useMemo(
    () => baseRequests.filter((r) => getRequestFormStatus(r) === 'uploaded').length,
    [baseRequests]
  );

  return (
    <div className="space-y-6">
      {/* Intro Card */}
      <div className="erp-card p-6">
        <h2 className="erp-section-title">Council Stock Requisitions</h2>
        <p className="erp-caption mt-1">
          Submit departmental requisitions, attach filled council request forms (PDF or image scan), and manage multi-tier approvals.
        </p>
      </div>

      {/* New Stock Request Form */}
      {canCreate && (
        <section className="erp-card overflow-hidden">
          <div className="flex items-center gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-50 text-[#0F9D8A] dark:bg-teal-950/60 dark:text-teal-400">
              <ClipboardList className="h-4 w-4" strokeWidth={1.75} />
            </div>
            <div>
              <h3 className="erp-section-title">New Stock Request</h3>
              <p className="erp-caption">
                Select department, requesting officer, items needed, and upload the filled council requisition form.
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

              {/* Section 1: Requisition Details */}
              <div>
                <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  1. Requisition Details
                </h4>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Request No. *
                    </label>
                    <input
                      type="text"
                      required
                      value={requestNo}
                      onChange={(e) => setRequestNo(e.target.value)}
                      placeholder="REQ-2026-001"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Department *
                    </label>
                    <select
                      required
                      value={departmentId}
                      onChange={(e) => setDepartmentId(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      {REQUEST_DEPARTMENTS.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Requested By *
                    </label>
                    <select
                      required
                      value={requestedByUid}
                      onChange={(e) => setRequestedByUid(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      {selectableUsers.length === 0 ? (
                        <option value="">No registered users found</option>
                      ) : (
                        selectableUsers.map((u) => (
                          <option key={u.uid} value={u.uid}>
                            {u.fullName}
                            {u.uid === userProfile?.uid ? ' (You)' : ''}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                </div>
              </div>

              {/* Section 2: Requested Items */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <div className="mb-3 flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    2. Items Requested (<span className="tabular-nums">{lines.length}</span>)
                  </h4>
                  <button
                    type="button"
                    onClick={handleAddLine}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2A4A] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Add Item Line
                  </button>
                </div>

                <div className="space-y-3">
                  {lines.map((line, idx) => {
                    const selected = activeItems.find((i) => i.id === line.itemId);
                    return (
                      <div
                        key={line.key}
                        className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60 md:grid-cols-12 md:items-end"
                      >
                        <div className="md:col-span-6">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Item #{idx + 1} *
                          </label>
                          <select
                            required
                            value={line.itemId}
                            onChange={(e) => handleLineChange(line.key, { itemId: e.target.value })}
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            <option value="">Select catalogue item...</option>
                            {activeItems.map((it) => (
                              <option key={it.id} value={it.id}>
                                {it.itemCode} — {it.name} (Available: {it.currentQty} {it.unitName})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                            Qty Needed *
                          </label>
                          <input
                            type="number"
                            min={1}
                            step="1"
                            required
                            value={line.quantity}
                            onChange={(e) => handleLineChange(line.key, { quantity: e.target.value })}
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm tabular-nums text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                        </div>

                        <div className="pb-2 text-xs text-slate-500 dark:text-slate-400 md:col-span-3">
                          {selected ? (
                            <span>
                              In store:{' '}
                              <strong
                                className={`font-mono tabular-nums ${
                                  selected.currentQty < 5
                                    ? 'text-amber-700 dark:text-amber-300'
                                    : 'text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                {selected.currentQty} {selected.unitName}
                              </strong>
                              {canViewCosts && selected.unitCost !== undefined
                                ? ` · Est. ${formatCurrency(
                                    selected.unitCost * Number(line.quantity || 0),
                                    appConfig.currencySymbol,
                                    appConfig.currencyPosition
                                  )}`
                                : ''}
                            </span>
                          ) : (
                            <span>Select an item to check stock</span>
                          )}
                        </div>

                        <div className="flex justify-end md:col-span-1">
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

              {/* Section 3: Filled Council Form Upload */}
              <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      3. Filled Council Request Form
                    </h4>
                    <p className="erp-caption mt-0.5">
                      Attach the signed/filled council requisition form (PDF max 240 KB, or PNG/JPG/WebP scan).
                    </p>
                  </div>
                  {formFileDataUrl ? (
                    <StatusPill
                      tone="success"
                      label="Form Attached"
                      icon={<CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />}
                    />
                  ) : (
                    <StatusPill
                      tone="warning"
                      label="Form Pending"
                      icon={<Clock className="h-3 w-3" strokeWidth={1.75} />}
                    />
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800">
                    <Upload className="h-3.5 w-3.5 text-[#0F9D8A]" strokeWidth={1.75} />
                    <span>
                      {formReading
                        ? 'Reading form...'
                        : formFileDataUrl
                          ? 'Replace Filled Form'
                          : 'Upload Filled Form'}
                    </span>
                    <input
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp"
                      onChange={handleSelectCouncilForm}
                      className="sr-only"
                    />
                  </label>

                  {formFileDataUrl ? (
                    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs dark:border-emerald-900/50 dark:bg-slate-900">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={1.75} />
                      <span className="max-w-[220px] truncate font-medium text-slate-800 dark:text-slate-200">
                        {formFileName}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewDoc({
                            title: `Council Request Form — ${requestNo}`,
                            fileName: formFileName,
                            dataUrl: formFileDataUrl,
                          })
                        }
                        className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200"
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFormFileName('');
                          setFormFileDataUrl('');
                        }}
                        title="Remove uploaded form"
                        className="rounded p-0.5 text-slate-400 hover:text-red-600"
                      >
                        <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                      </button>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      No form uploaded yet — you can upload it now or attach it later.
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Purpose / Remarks
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Briefly state why these items are needed..."
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
                disabled={submitting || formReading}
                className="inline-flex items-center gap-2 rounded-lg bg-[#0F2A4A] px-5 py-2 text-sm font-semibold text-white hover:bg-[#163861] disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
                {submitting ? 'Submitting Request...' : 'Submit Stock Request'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Requests Table */}
      <section className="erp-card overflow-hidden">
        <div className="flex flex-col justify-between gap-2 border-b border-slate-200 px-6 py-5 sm:flex-row sm:items-center dark:border-slate-800">
          <div>
            <h3 className="erp-section-title">
              {isAdmin || canViewAll
                ? `All Council Stock Requests (`
                : `My Stock Requests (`}
              <span className="tabular-nums">{visibleRequests.length}</span>)
            </h3>
            <p className="erp-caption mt-0.5">
              Review uploaded council request forms, approval stages, or attach missing forms.
            </p>
          </div>
        </div>

        <DataTableToolbar
          searchValue={searchTerm}
          onSearchChange={(val) => {
            setSearchTerm(val);
            setPage(1);
          }}
          searchPlaceholder="Search request no, staff, department, or items..."
          filterChips={[
            { id: 'all', label: 'All Forms', count: baseRequests.length },
            { id: 'pending', label: 'Form Pending', count: pendingFormCount },
            { id: 'uploaded', label: 'Form Uploaded', count: uploadedFormCount },
          ]}
          activeFilter={formStatusFilter}
          onFilterChange={(id) => {
            setFormStatusFilter(id as 'all' | 'uploaded' | 'pending');
            setPage(1);
          }}
          columns={columns}
          onToggleColumn={handleToggleColumn}
          onExport={canExport ? handleExport : undefined}
          extraControls={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as 'all' | StockRequestStatus);
                  setPage(1);
                }}
                aria-label="Filter by request status"
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Approval Stages</option>
                <option value="submitted">Submitted</option>
                <option value="section_approved">Section Approved</option>
                <option value="secretary_approved">Asst. Exec. Approved</option>
                <option value="president_approved">Executive Approved</option>
                <option value="issued">Issued</option>
                <option value="completed">Completed</option>
                <option value="rejected">Rejected</option>
              </select>
              <input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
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
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              />
              {(statusFilter !== 'all' || fromDate || toDateFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setFromDate('');
                    setToDateFilter('');
                    setPage(1);
                  }}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-[#0F9D8A] hover:bg-slate-50 dark:border-slate-700"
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
          ) : paginatedRequests.length === 0 ? (
            <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
              No stock requests found for your current filters.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                <tr>
                  {visibleColumns.date && <th className="px-4 py-3">Date</th>}
                  {visibleColumns.requestNo && <th className="px-4 py-3">Request No</th>}
                  {visibleColumns.requester && <th className="px-4 py-3">Department &amp; Staff</th>}
                  {visibleColumns.items && <th className="px-4 py-3">Requested Items</th>}
                  {visibleColumns.councilForm && <th className="px-4 py-3">Filled Council Form</th>}
                  {visibleColumns.status && <th className="px-4 py-3">Status</th>}
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedRequests.map((req) => {
                  const formSt = getRequestFormStatus(req);
                  const stMeta = STATUS_META[req.status] || STATUS_META.submitted;
                  const canUploadToReq =
                    req.status !== 'completed' &&
                    req.status !== 'rejected' &&
                    (isAdmin ||
                      canEdit ||
                      req.requestedByUid === userProfile?.uid ||
                      req.createdByUid === userProfile?.uid);
                  const nextApproval = getNextApprovalStatus(req);
                  const canReject =
                    canApprove &&
                    req.status !== 'completed' &&
                    req.status !== 'rejected' &&
                    req.status !== 'issued';
                  const canMarkIssued =
                    (isAdmin || hasPermission('stockOut', 'create')) &&
                    (req.status === 'secretary_approved' || req.status === 'president_approved');
                  const canMarkCompleted =
                    (isAdmin || hasPermission('stockOut', 'create')) && req.status === 'issued';
                  const isBusy = busyRequestId === req.id;

                  const rowActions: RowActionItem[] = [
                    {
                      label: 'View Filled Form',
                      icon: <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !(formSt === 'uploaded' && req.formFileDataUrl),
                      onClick: () =>
                        req.formFileDataUrl &&
                        setPreviewDoc({
                          title: `Council Request Form — ${req.requestNo}`,
                          fileName: req.formFileName || 'council-request-form',
                          dataUrl: req.formFileDataUrl,
                        }),
                    },
                    {
                      label: formSt === 'uploaded' ? 'Replace Filled Form' : 'Upload Filled Form',
                      icon: <Upload className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !canUploadToReq,
                      tone: formSt === 'pending' ? 'accent' : 'default',
                      onClick: () => openAttachFormModal(req),
                    },
                    {
                      label: 'Approve Request',
                      icon: <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !nextApproval,
                      disabled: isBusy,
                      tone: 'accent',
                      onClick: () => nextApproval && handleTransitionStatus(req, nextApproval),
                    },
                    {
                      label: 'Mark Issued',
                      icon: <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !canMarkIssued,
                      disabled: isBusy,
                      tone: 'accent',
                      onClick: () => handleTransitionStatus(req, 'issued'),
                    },
                    {
                      label: 'Mark Completed',
                      icon: <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !canMarkCompleted,
                      disabled: isBusy,
                      tone: 'accent',
                      onClick: () => handleTransitionStatus(req, 'completed'),
                    },
                    {
                      label: 'Reject Request',
                      icon: <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !canReject,
                      disabled: isBusy,
                      tone: 'danger',
                      onClick: () => handleTransitionStatus(req, 'rejected'),
                    },
                  ];

                  return (
                    <tr key={req.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      {visibleColumns.date && (
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatDate(req.createdAt)}
                        </td>
                      )}
                      {visibleColumns.requestNo && (
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono font-semibold text-[#0F2A4A] dark:text-teal-400">
                          {req.requestNo}
                        </td>
                      )}
                      {visibleColumns.requester && (
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {req.requestedByName}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {req.departmentName}
                          </p>
                        </td>
                      )}
                      {visibleColumns.items && (
                        <td className="max-w-xs px-4 py-3.5">
                          <p className="font-medium text-slate-800 dark:text-slate-200">
                            {req.itemsSummary || `${req.itemCount} item(s)`}
                          </p>
                          {req.notes && (
                            <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {req.notes}
                            </p>
                          )}
                          {canViewCosts && (
                            <p className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                              Est.{' '}
                              {formatCurrency(
                                req.totalEstimatedValue || 0,
                                appConfig.currencySymbol,
                                appConfig.currencyPosition
                              )}
                            </p>
                          )}
                        </td>
                      )}
                      {visibleColumns.councilForm && (
                        <td className="whitespace-nowrap px-4 py-3.5">
                          {formSt === 'uploaded' && req.formFileDataUrl ? (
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
                        </td>
                      )}
                      {visibleColumns.status && (
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <StatusPill tone={stMeta.tone} label={stMeta.label} />
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-3.5 text-right">
                        <RowActionMenu items={rowActions} ariaLabel={`Actions for ${req.requestNo}`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <PaginationBar
          totalItems={visibleRequests.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </section>

      {/* Attach / Replace Filled Council Form Side Drawer */}
      <SideDrawer
        isOpen={Boolean(attachTarget)}
        onClose={() => setAttachTarget(null)}
        title="Upload Filled Council Form"
        subtitle={
          attachTarget ? `${attachTarget.requestNo} · ${attachTarget.departmentName}` : undefined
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
              form="attach-council-form"
              disabled={attachSaving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A4A] px-4 py-2 text-sm font-semibold text-white hover:bg-[#163861] disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" strokeWidth={1.75} />
              {attachSaving ? 'Uploading...' : 'Save Filled Form'}
            </button>
          </>
        }
      >
        {attachTarget && (
          <form id="attach-council-form" onSubmit={handleSaveAttachedForm} className="space-y-5">
            {attachError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                <p>{attachError}</p>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Filled Council Form File (PDF max 240 KB or Image) *
              </label>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Upload className="h-3.5 w-3.5 text-[#0F9D8A]" strokeWidth={1.75} />
                  <span>{attachDataUrl ? 'Change File' : 'Choose Filled Form'}</span>
                  <input
                    type="file"
                    accept=".pdf,image/png,image/jpeg,image/webp"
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
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Attach the signed requisition document to mark this request as Form Uploaded.
              </p>
            </div>
          </form>
        )}
      </SideDrawer>

      {/* Preview Uploaded Council Form Modal */}
      {previewDoc && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {previewDoc.title}
                </h3>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {previewDoc.fileName}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={previewDoc.dataUrl}
                  download={previewDoc.fileName}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A4A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163861]"
                >
                  <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Download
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
              {previewDoc.dataUrl.startsWith('data:image/') ? (
                <img
                  src={previewDoc.dataUrl}
                  alt={previewDoc.fileName}
                  className="mx-auto max-h-[70vh] w-auto object-contain"
                />
              ) : (
                <iframe
                  title={previewDoc.fileName}
                  src={previewDoc.dataUrl}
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
