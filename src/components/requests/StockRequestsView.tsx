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
  PackageMinus,
  Pencil,
  Ban,
  History,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase/client';
import { recordAuditLog } from '@/src/firebase/seedService';
import {
  executeStockOutTransaction,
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
import { useToast } from '@/src/context/ToastContext';
import { normalizeRoleId } from '@/src/config/defaultRoles';
import {
  exportRowsToFile,
  formatCurrency,
  formatDate,
  formatDateTime,
  isDateWithinRange,
  toIsoDateLocal,
} from '@/src/utils/dateFormat';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { HistoryWindowControls } from '@/src/components/common/QueryWindowBar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { RowActionMenu, type RowActionItem } from '@/src/components/common/RowActionMenu';
import { SideDrawer } from '@/src/components/common/SideDrawer';
import { StatusPill, type StatusPillTone } from '@/src/components/common/StatusBadge';
import type {
  AppNotification,
  ItemWithCost,
  OlderRecordsToggleState,
  StockRequest,
  StockRequestLine,
  StockRequestStatus,
  UserDirectoryEntry,
} from '@/src/types/inventory';

interface RequestLineDraft {
  key: string;
  itemId: string;
  quantity: string;
}

interface StockRequestsViewProps {
  items: ItemWithCost[];
  requests: StockRequest[];
  registeredUsers: UserDirectoryEntry[];
  notifications?: AppNotification[];
  loading: boolean;
  requestsWindow?: OlderRecordsToggleState;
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
  return r.formStatus === 'uploaded' || Boolean(r.formFileUrl) || Boolean(r.formFileDataUrl)
    ? 'uploaded'
    : 'pending';
}

const STATUS_META: Record<StockRequestStatus, { label: string; tone: StatusPillTone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  submitted: { label: 'Submitted', tone: 'neutral' },
  pending_dept_approval: { label: 'Dept. Approval Pending', tone: 'warning' },
  section_approved: { label: 'Section Approved', tone: 'warning' },
  secretary_approved: { label: 'Asst. Exec. Approved', tone: 'warning' },
  president_approved: { label: 'Executive Approved', tone: 'success' },
  approved: { label: 'Approved', tone: 'success' },
  partially_issued: { label: 'Partially Issued', tone: 'warning' },
  issued: { label: 'Issued', tone: 'success' },
  completed: { label: 'Completed', tone: 'success' },
  rejected: { label: 'Rejected', tone: 'danger' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

function canIssueRequestStatus(status: StockRequestStatus): boolean {
  return (
    status === 'approved' ||
    status === 'president_approved' ||
    status === 'secretary_approved' ||
    status === 'partially_issued'
  );
}

export function StockRequestsView({
  items,
  requests,
  registeredUsers,
  notifications = [],
  loading,
  requestsWindow,
  onViewItem,
}: StockRequestsViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { showToast } = useToast();

  const isAdmin = userProfile?.role === 'administrator';
  const canViewAll = hasPermission('requests', 'viewAll');
  const canCreate = hasPermission('requests', 'create');
  const canEdit = hasPermission('requests', 'edit');
  const canApprove = hasPermission('requests', 'approve');
  const canApproveHighValue = hasPermission('requests', 'approveHighValue');
  const canIssueStock = isAdmin || hasPermission('stockOut', 'create');
  const canExport = hasPermission('requests', 'export');
  const canViewCosts =
    hasPermission('inventory', 'viewCosts') || hasPermission('reports', 'viewFinancial');

  const dateFmt = appConfig.dateFormat ?? 'DD MMM YYYY';
  const tz = appConfig.timeZone ?? 'Indian/Maldives';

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

  // New / Edit draft form state
  const [editingDraft, setEditingDraft] = useState<StockRequest | null>(null);
  const [requestNo, setRequestNo] = useState(() => generateRequestNo(requests));
  const [departmentId, setDepartmentId] = useState(() =>
    resolveDefaultDepartmentId(userProfile?.departmentId, userProfile?.departmentName)
  );
  const [requestedByUid, setRequestedByUid] = useState(() => userProfile?.uid || '');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<RequestLineDraft[]>([
    { key: 'req_line_1', itemId: '', quantity: '1' },
  ]);
  const [selectedFormFile, setSelectedFormFile] = useState<File | null>(null);
  const [formFileName, setFormFileName] = useState('');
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
    progress: true,
    councilForm: true,
    status: true,
  });

  // Modals & Drawers
  const [previewDoc, setPreviewDoc] = useState<{
    title: string;
    fileName: string;
    url: string;
  } | null>(null);

  const [attachTarget, setAttachTarget] = useState<StockRequest | null>(null);
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [attachFileName, setAttachFileName] = useState('');
  const [attachError, setAttachError] = useState<string | null>(null);
  const [attachSaving, setAttachSaving] = useState(false);

  const [detailTarget, setDetailTarget] = useState<StockRequest | null>(null);

  const [decisionTarget, setDecisionTarget] = useState<{
    req: StockRequest;
    mode: 'approve' | 'reject' | 'cancel';
    nextStatus: StockRequestStatus;
  } | null>(null);
  const [decisionComment, setDecisionComment] = useState('');
  const [decisionBusy, setDecisionBusy] = useState(false);

  // Issue stock drawer
  const [issueTarget, setIssueTarget] = useState<StockRequest | null>(null);
  const [issueQuantities, setIssueQuantities] = useState<Record<string, string>>({});
  const [issueRefNo, setIssueRefNo] = useState('');
  const [issueDate, setIssueDate] = useState(() => toIsoDateLocal(new Date(), tz));
  const [issueGivenBy, setIssueGivenBy] = useState('');
  const [issueTakenBy, setIssueTakenBy] = useState('');
  const [issueIdempotencyKey, setIssueIdempotencyKey] = useState('');
  const [issueError, setIssueError] = useState<string | null>(null);
  const [issuing, setIssuing] = useState(false);

  const baseRequests = useMemo(() => {
    if (!userProfile) return [];
    return requests.filter((r) => {
      if (isAdmin || canViewAll || canApprove) return true;
      return r.requestedByUid === userProfile.uid || r.createdByUid === userProfile.uid;
    });
  }, [requests, userProfile, isAdmin, canViewAll, canApprove]);

  const visibleRequests = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return baseRequests
      .filter((r) => {
        if (statusFilter !== 'all' && r.status !== statusFilter) return false;
        if (formStatusFilter !== 'all' && getRequestFormStatus(r) !== formStatusFilter) {
          return false;
        }
        if (fromDate || toDateFilter) {
          if (!isDateWithinRange(r.createdAt, fromDate, toDateFilter, tz)) return false;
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
  }, [baseRequests, searchTerm, statusFilter, formStatusFilter, fromDate, toDateFilter, tz]);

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
    { key: 'progress', label: 'Fulfillment', visible: visibleColumns.progress },
    { key: 'councilForm', label: 'Filled Council Form', visible: visibleColumns.councilForm },
    { key: 'status', label: 'Status', visible: visibleColumns.status },
  ];

  const handleToggleColumn = (key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleAddLine = () => {
    if (lines.length >= MAX_VOUCHER_LINES) {
      setFormError(`Each request supports up to ${MAX_VOUCHER_LINES} line items for atomic stock issuance.`);
      return;
    }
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

  const handleLineChange = (key: string, patch: Partial<RequestLineDraft>) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const handleSelectCouncilForm = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);
    try {
      validateUploadFile(file);
      setSelectedFormFile(file);
      setFormFileName(file.name);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to validate the selected form file.');
    }
  };

  const handleResetForm = () => {
    setEditingDraft(null);
    setFormError(null);
    setLines([{ key: `req_line_${Date.now()}`, itemId: '', quantity: '1' }]);
    setNotes('');
    setSelectedFormFile(null);
    setFormFileName('');
    setRequestNo(generateRequestNo(requests));
    if (userProfile?.uid) setRequestedByUid(userProfile.uid);
  };

  const loadDraftIntoForm = (req: StockRequest) => {
    setEditingDraft(req);
    setRequestNo(req.requestNo);
    setDepartmentId(resolveDefaultDepartmentId(req.departmentId, req.departmentName));
    setRequestedByUid(req.requestedByUid);
    setNotes(req.notes || '');
    setSelectedFormFile(null);
    setFormFileName(req.formFileName || '');
    if (req.lines && req.lines.length > 0) {
      setLines(
        req.lines.map((l, idx) => ({
          key: `edit_line_${idx}_${l.itemId}`,
          itemId: l.itemId,
          quantity: String(l.requestedQty),
        }))
      );
    } else {
      setLines([{ key: `req_line_${Date.now()}`, itemId: '', quantity: '1' }]);
    }
    setFormError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const saveRequest = async (submitImmediately: boolean) => {
    setFormError(null);
    if (!userProfile) return;

    const cleanReqNo = requestNo.trim() || generateRequestNo(requests);
    if (cleanReqNo.length < 2) {
      setFormError('Please enter a valid request reference number.');
      return;
    }

    if (lines.length > MAX_VOUCHER_LINES) {
      setFormError(`Each request may include at most ${MAX_VOUCHER_LINES} line items.`);
      return;
    }

    if (lines.some((l) => !l.itemId)) {
      setFormError('Please select an inventory item on every line or remove blank rows.');
      return;
    }

    const seen = new Set<string>();
    let estimatedTotal = 0;
    let totalRequestedQty = 0;
    const summaryParts: string[] = [];
    const structuredLines: StockRequestLine[] = [];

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
      const unitCost = item.unitCost ?? 0;
      estimatedTotal += unitCost * qty;
      totalRequestedQty += qty;
      summaryParts.push(`${item.name} (${qty} ${item.unitName})`);
      structuredLines.push({
        itemId: item.id,
        itemCode: item.itemCode,
        itemName: item.name,
        unitName: item.unitName,
        requestedQty: qty,
        issuedQty: 0,
        ...(canViewCosts ? { unitCost } : {}),
      });
    }

    const deptObj =
      REQUEST_DEPARTMENTS.find((d) => d.id === departmentId) ?? REQUEST_DEPARTMENTS[0];

    const requester = selectableUsers.find((u) => u.uid === requestedByUid);
    if (!requester) {
      setFormError('Please select a registered user in Requested By.');
      return;
    }

    const reqId = editingDraft?.id || `req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const workflow = appConfig.approvalWorkflow;
    const initialSubmittedStatus: StockRequestStatus = submitImmediately
      ? workflow?.requireDepartmentApproval === false
        ? 'submitted'
        : 'submitted'
      : 'draft';

    setSubmitting(true);
    let uploadedStoragePath: string | undefined;

    try {
      let formStorageMeta: {
        formFileName?: string;
        formStoragePath?: string;
        formFileUrl?: string;
        formMimeType?: string;
        formFileSize?: number;
      } = {};

      if (selectedFormFile) {
        const uploaded = await uploadCouncilFile({
          file: selectedFormFile,
          folder: 'stock-requests',
          recordId: reqId,
        });
        uploadedStoragePath = uploaded.storagePath;
        formStorageMeta = {
          formFileName: uploaded.fileName,
          formStoragePath: uploaded.storagePath,
          formFileUrl: uploaded.downloadUrl,
          formMimeType: uploaded.mimeType,
          formFileSize: uploaded.sizeBytes,
        };
      } else if (editingDraft) {
        if (editingDraft.formFileName) formStorageMeta.formFileName = editingDraft.formFileName;
        if (editingDraft.formStoragePath) formStorageMeta.formStoragePath = editingDraft.formStoragePath;
        if (editingDraft.formFileUrl) formStorageMeta.formFileUrl = editingDraft.formFileUrl;
      }

      const hasForm = Boolean(formStorageMeta.formFileUrl || editingDraft?.formFileDataUrl);
      const formStatus: 'uploaded' | 'pending' = hasForm ? 'uploaded' : 'pending';

      const historyEntry = {
        action: submitImmediately ? 'submitted' : 'saved_draft',
        fromStatus: (editingDraft?.status || 'draft') as StockRequestStatus,
        toStatus: initialSubmittedStatus,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
        comment: submitImmediately
          ? `Submitted for ${deptObj.name} (${lines.length} line(s))`
          : 'Saved as draft requisition',
        timestampIso: new Date().toISOString(),
      };

      const payload: Record<string, unknown> = {
        id: reqId,
        requestNo: cleanReqNo.slice(0, 40),
        departmentId: deptObj.id.slice(0, 64),
        departmentName: deptObj.name.slice(0, 100),
        requestedByUid: requester.uid,
        requestedByName: requester.fullName.slice(0, 100),
        createdByUid: editingDraft?.createdByUid || userProfile.uid,
        status: initialSubmittedStatus,
        totalEstimatedValue: Number(estimatedTotal.toFixed(2)),
        itemCount: structuredLines.length,
        totalRequestedQty,
        totalIssuedQty: 0,
        lines: structuredLines,
        itemsSummary: summaryParts.join(', ').slice(0, 500),
        approvalHistory: [...(editingDraft?.approvalHistory ?? []), historyEntry],
        ...(notes.trim() ? { notes: notes.trim().slice(0, 400) } : {}),
        formStatus,
        ...formStorageMeta,
        isSample: false,
        orgId: 'council',
        updatedAt: serverTimestamp(),
      };

      if (editingDraft) {
        await updateDoc(doc(db, 'stockRequests', reqId), payload);
      } else {
        await setDoc(doc(db, 'stockRequests', reqId), {
          ...payload,
          createdAt: serverTimestamp(),
        });
      }

      await recordAuditLog({
        action: editingDraft
          ? submitImmediately
            ? 'STOCK_REQUEST_SUBMITTED'
            : 'STOCK_REQUEST_DRAFT_UPDATED'
          : submitImmediately
            ? 'STOCK_REQUEST_CREATED'
            : 'STOCK_REQUEST_DRAFT_SAVED',
        module: 'requests',
        targetId: reqId,
        targetLabel: cleanReqNo,
        referenceNo: cleanReqNo,
        details: `${submitImmediately ? 'Submitted' : 'Saved draft'} stock request ${cleanReqNo} for ${deptObj.name} requested by ${requester.fullName} (${lines.length} line(s); Filled Council Form: ${
          hasForm ? `Uploaded (${formStorageMeta.formFileName || 'Form'})` : 'Pending'
        }).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        submitImmediately ? 'Stock Request Submitted' : 'Draft Request Saved',
        submitImmediately ? (hasForm ? 'success' : 'warning') : 'info',
        submitImmediately
          ? hasForm
            ? `${cleanReqNo} submitted with filled council request form attached.`
            : `${cleanReqNo} submitted. Filled council form is marked Pending until uploaded.`
          : `${cleanReqNo} saved as a draft. Submit it when ready for approval.`
      );

      handleResetForm();
      setRequestNo(`REQ-${new Date().getFullYear()}-${String(requests.length + 2).padStart(3, '0')}`);
    } catch (err) {
      await deleteStorageObjectSafe(uploadedStoragePath);
      setFormError(err instanceof Error ? err.message : 'Unable to save stock request.');
    } finally {
      setSubmitting(false);
    }
  };

  const openAttachFormModal = (req: StockRequest) => {
    setAttachTarget(req);
    setAttachFile(null);
    setAttachFileName('');
    setAttachError(null);
  };

  const handleSelectAttachFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAttachError(null);
    try {
      validateUploadFile(file);
      setAttachFile(file);
      setAttachFileName(file.name);
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Unable to validate selected file.');
    }
  };

  const handleSaveAttachedForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!attachTarget || !userProfile) return;
    if (!attachFile) {
      setAttachError('Please select a filled council request form (PDF or image) to upload.');
      return;
    }
    setAttachSaving(true);
    setAttachError(null);
    let uploadedStoragePath: string | undefined;
    try {
      const uploaded = await uploadCouncilFile({
        file: attachFile,
        folder: 'stock-requests',
        recordId: attachTarget.id,
      });
      uploadedStoragePath = uploaded.storagePath;

      await updateDoc(doc(db, 'stockRequests', attachTarget.id), {
        formStatus: 'uploaded',
        formFileName: uploaded.fileName.slice(0, 140),
        formStoragePath: uploaded.storagePath,
        formFileUrl: uploaded.downloadUrl,
        formMimeType: uploaded.mimeType,
        formFileSize: uploaded.sizeBytes,
        updatedAt: serverTimestamp(),
      });

      await recordAuditLog({
        action: 'REQUEST_FORM_UPLOADED',
        module: 'requests',
        targetId: attachTarget.id,
        targetLabel: attachTarget.requestNo,
        referenceNo: attachTarget.requestNo,
        details: `Uploaded filled council request form (${uploaded.fileName}) to Firebase Storage for ${attachTarget.requestNo}.`,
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
      await deleteStorageObjectSafe(uploadedStoragePath);
      setAttachError(err instanceof Error ? err.message : 'Unable to save filled form.');
    } finally {
      setAttachSaving(false);
    }
  };

  const getNextApprovalStatus = (req: StockRequest): StockRequestStatus | null => {
    if (!canApprove) return null;
    const resolvedRole = normalizeRoleId(userProfile?.role);
    const workflow = appConfig.approvalWorkflow;
    const requireExecForHigh = workflow?.requireExecutiveForHighValue !== false;
    const isHighValue =
      requireExecForHigh && req.totalEstimatedValue >= appConfig.highValueThreshold;

    if (req.status === 'submitted' || req.status === 'pending_dept_approval') {
      if (resolvedRole === 'council_executive' && canApproveHighValue) {
        return 'president_approved';
      }
      if (resolvedRole === 'assistant_council_executive' || isAdmin) {
        return isHighValue ? 'secretary_approved' : 'approved';
      }
      return workflow?.requireDepartmentApproval === false ? 'approved' : 'section_approved';
    }
    if (req.status === 'section_approved') {
      if (resolvedRole === 'council_executive' && canApproveHighValue) return 'president_approved';
      if (resolvedRole === 'assistant_council_executive' || isAdmin) {
        return isHighValue ? 'secretary_approved' : 'approved';
      }
    }
    if (req.status === 'secretary_approved' && isHighValue && canApproveHighValue) {
      return 'president_approved';
    }
    return null;
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget || !userProfile) return;
    const { req, mode, nextStatus } = decisionTarget;
    if (mode === 'reject' && !decisionComment.trim()) {
      return;
    }

    setDecisionBusy(true);
    try {
      const historyEntry = {
        action: mode === 'approve' ? 'approved' : mode === 'reject' ? 'rejected' : 'cancelled',
        fromStatus: req.status,
        toStatus: nextStatus,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
        ...(decisionComment.trim() ? { comment: decisionComment.trim().slice(0, 300) } : {}),
        timestampIso: new Date().toISOString(),
      };

      const patch: Record<string, unknown> = {
        status: nextStatus,
        approvalHistory: [...(req.approvalHistory ?? []), historyEntry],
        updatedAt: serverTimestamp(),
      };

      if (mode === 'approve') {
        patch.approvedByUid = userProfile.uid;
        patch.approvedByName = userProfile.fullName;
        patch.approvedAtIso = new Date().toISOString();
      } else if (mode === 'reject') {
        patch.rejectionReason = decisionComment.trim().slice(0, 300);
      }

      await updateDoc(doc(db, 'stockRequests', req.id), patch);

      await recordAuditLog({
        action:
          mode === 'approve'
            ? 'STOCK_REQUEST_APPROVED'
            : mode === 'reject'
              ? 'STOCK_REQUEST_REJECTED'
              : 'STOCK_REQUEST_CANCELLED',
        module: 'requests',
        targetId: req.id,
        targetLabel: req.requestNo,
        referenceNo: req.requestNo,
        reason: decisionComment.trim() || undefined,
        details: `${req.requestNo} transitioned from ${req.status} to ${nextStatus}${decisionComment.trim() ? ` (${decisionComment.trim()})` : ''}.`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        mode === 'approve'
          ? 'Request Approved'
          : mode === 'reject'
            ? 'Request Rejected'
            : 'Request Cancelled',
        mode === 'approve' ? 'success' : 'warning',
        `${req.requestNo} marked as ${STATUS_META[nextStatus]?.label || nextStatus}.`
      );
      setDecisionTarget(null);
      setDecisionComment('');
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `stockRequests/${req.id}`);
    } finally {
      setDecisionBusy(false);
    }
  };

  const openIssueDrawer = (req: StockRequest) => {
    const qtyMap: Record<string, string> = {};
    for (const line of req.lines ?? []) {
      const remaining = Math.max(0, line.requestedQty - line.issuedQty);
      const item = items.find((i) => i.id === line.itemId);
      const available = item ? item.currentQty : 0;
      const suggested = Math.min(remaining, available);
      qtyMap[line.itemId] = String(suggested > 0 ? suggested : 0);
    }
    setIssueTarget(req);
    setIssueQuantities(qtyMap);
    setIssueRefNo(generateMovementReference('ISS'));
    setIssueDate(toIsoDateLocal(new Date(), tz));
    setIssueGivenBy(userProfile?.fullName || '');
    setIssueTakenBy(req.requestedByName);
    setIssueIdempotencyKey(generateIdempotencyKey('issue_req'));
    setIssueError(null);
  };

  const handleConfirmIssueStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueTarget || !userProfile) return;
    setIssueError(null);

    const requestLines = issueTarget.lines ?? [];
    if (requestLines.length === 0) {
      setIssueError('This legacy request has no structured line items. Issue via the Stock Out module.');
      return;
    }

    const linesToIssue: { itemId: string; quantity: number }[] = [];
    for (const rl of requestLines) {
      const qty = Number(issueQuantities[rl.itemId] || 0);
      if (qty > 0) {
        const remaining = Math.max(0, rl.requestedQty - rl.issuedQty);
        if (qty > remaining) {
          setIssueError(
            `${rl.itemName}: cannot issue ${qty} ${rl.unitName} because only ${remaining} remain unissued.`
          );
          return;
        }
        linesToIssue.push({ itemId: rl.itemId, quantity: qty });
      }
    }

    if (linesToIssue.length === 0) {
      setIssueError('Enter at least one positive quantity to issue.');
      return;
    }
    if (linesToIssue.length > MAX_VOUCHER_LINES) {
      setIssueError(`You can issue up to ${MAX_VOUCHER_LINES} lines per atomic voucher.`);
      return;
    }

    setIssuing(true);
    try {
      const result = await executeStockOutTransaction({
        lines: linesToIssue,
        departmentName: issueTarget.departmentName,
        givenByName: issueGivenBy.trim() || userProfile.fullName,
        takenByName: issueTakenBy.trim() || issueTarget.requestedByName,
        referenceNo: issueRefNo,
        effectiveDate: issueDate,
        reason: `Issued against ${issueTarget.requestNo}`,
        requestId: issueTarget.id,
        existingNotifications: notifications,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
        idempotencyKey: issueIdempotencyKey,
      });

      showToast(
        'Stock Issued Atomically',
        'success',
        `Voucher ${result.referenceNo} posted against ${issueTarget.requestNo}.`
      );
      setIssueTarget(null);
    } catch (err) {
      setIssueError(err instanceof Error ? err.message : 'Unable to issue stock for request.');
    } finally {
      setIssuing(false);
    }
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    const rows = visibleRequests.map((r) => {
      const base: Record<string, string | number> = {
        Date: formatDate(r.createdAt, dateFmt, tz),
        'Request No': r.requestNo,
        Department: r.departmentName,
        'Requested By': r.requestedByName,
        'Item Lines': r.itemCount,
        Items: r.itemsSummary || '—',
        'Issued / Requested':
          r.totalRequestedQty !== undefined
            ? `${r.totalIssuedQty ?? 0} / ${r.totalRequestedQty}`
            : '—',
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
          Create drafts or submit departmental requisitions, upload filled council request forms to Firebase Storage, track multi-step approvals, and issue approved items atomically.
        </p>
      </div>

      {/* New / Draft Stock Request Form */}
      {canCreate && (
        <section className="erp-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-teal-50 text-[#009C91] dark:bg-teal-950/60 dark:text-teal-400">
                <ClipboardList className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div>
                <h3 className="erp-section-title">
                  {editingDraft ? `Editing Draft: ${editingDraft.requestNo}` : 'New Stock Request'}
                </h3>
                <p className="erp-caption">
                  Select department, requesting officer, up to {MAX_VOUCHER_LINES} line items, and attach the filled council form.
                </p>
              </div>
            </div>
            {editingDraft && (
              <button
                type="button"
                onClick={handleResetForm}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                Cancel Draft Edit
              </button>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void saveRequest(true);
            }}
          >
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
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
                    2. Items Requested (<span className="tabular-nums">{lines.length}</span> /{' '}
                    {MAX_VOUCHER_LINES})
                  </h4>
                  <button
                    type="button"
                    onClick={handleAddLine}
                    disabled={lines.length >= MAX_VOUCHER_LINES}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#17294B] hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400"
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
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
                            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-right font-mono text-sm tabular-nums text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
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
                      Attach the signed/filled council requisition form (PDF, PNG, JPG, WebP, DOCX, or XLSX up to 10 MB — stored in Firebase Storage).
                    </p>
                  </div>
                  {selectedFormFile || editingDraft?.formFileUrl || editingDraft?.formFileDataUrl ? (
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
                    <Upload className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
                    <span>{formFileName ? 'Replace Filled Form' : 'Upload Filled Form'}</span>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx,.xls,.xlsx,image/png,image/jpeg,image/webp"
                      onChange={handleSelectCouncilForm}
                      className="sr-only"
                    />
                  </label>

                  {formFileName ? (
                    <div className="flex min-w-0 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs dark:border-emerald-900/50 dark:bg-slate-900">
                      <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={1.75} />
                      <span className="max-w-[240px] truncate font-medium text-slate-800 dark:text-slate-200">
                        {formFileName}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFormFile(null);
                          setFormFileName('');
                        }}
                        title="Remove selected form"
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
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            {/* Sticky Form Footer */}
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-slate-50/95 px-6 py-4 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
              <button
                type="button"
                onClick={handleResetForm}
                disabled={submitting}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
              >
                Clear Form
              </button>
              <button
                type="button"
                onClick={() => void saveRequest(false)}
                disabled={submitting}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {submitting ? 'Saving...' : 'Save as Draft'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-lg bg-[#17294B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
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
              {isAdmin || canViewAll || canApprove
                ? 'All Council Stock Requests ('
                : 'My Stock Requests ('}
              <span className="tabular-nums">{visibleRequests.length}</span>)
            </h3>
            <p className="erp-caption mt-0.5">
              Review filled council request forms, approval history, and atomic issuance progress. Records cannot be deleted; use Cancel or Reject instead.
            </p>
          </div>
          <HistoryWindowControls olderState={requestsWindow} />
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
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Approval Stages</option>
                <option value="draft">Draft</option>
                <option value="submitted">Submitted</option>
                <option value="section_approved">Section Approved</option>
                <option value="secretary_approved">Asst. Exec. Approved</option>
                <option value="president_approved">Executive Approved</option>
                <option value="approved">Approved</option>
                <option value="partially_issued">Partially Issued</option>
                <option value="completed">Completed</option>
                <option value="rejected">Rejected</option>
                <option value="cancelled">Cancelled</option>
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
              {(statusFilter !== 'all' || fromDate || toDateFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('all');
                    setFromDate('');
                    setToDateFilter('');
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
                  {visibleColumns.progress && <th className="px-4 py-3 text-right">Issued</th>}
                  {visibleColumns.councilForm && <th className="px-4 py-3">Filled Council Form</th>}
                  {visibleColumns.status && <th className="px-4 py-3">Status</th>}
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedRequests.map((req) => {
                  const formSt = getRequestFormStatus(req);
                  const docUrl = resolveDocumentUrl({
                    storageUrl: req.formFileUrl,
                    legacyDataUrl: req.formFileDataUrl,
                  });
                  const stMeta = STATUS_META[req.status] || STATUS_META.submitted;
                  const isOwn =
                    req.requestedByUid === userProfile?.uid || req.createdByUid === userProfile?.uid;
                  const canEditDraft = req.status === 'draft' && (isAdmin || canEdit || isOwn);
                  const canCancelReq =
                    (req.status === 'draft' || req.status === 'submitted') &&
                    (isAdmin || isOwn);
                  const canUploadToReq =
                    req.status !== 'completed' &&
                    req.status !== 'rejected' &&
                    req.status !== 'cancelled' &&
                    (isAdmin || canEdit || isOwn);
                  const nextApproval = getNextApprovalStatus(req);
                  const canReject =
                    canApprove &&
                    req.status !== 'draft' &&
                    req.status !== 'completed' &&
                    req.status !== 'rejected' &&
                    req.status !== 'cancelled' &&
                    req.status !== 'issued' &&
                    req.status !== 'partially_issued';
                  const hasRemainingLines =
                    (req.lines ?? []).some((l) => l.issuedQty < l.requestedQty) ||
                    ((req.lines ?? []).length === 0 && req.status !== 'issued');
                  const canIssueNow =
                    canIssueStock && canIssueRequestStatus(req.status) && hasRemainingLines;

                  const rowActions: RowActionItem[] = [
                    {
                      label: 'View Details & History',
                      icon: <History className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      onClick: () => setDetailTarget(req),
                    },
                    {
                      label: 'Edit Draft & Submit',
                      icon: <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !canEditDraft,
                      tone: 'accent',
                      onClick: () => loadDraftIntoForm(req),
                    },
                    {
                      label: 'View Filled Form',
                      icon: <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !(formSt === 'uploaded' && docUrl),
                      onClick: () =>
                        docUrl &&
                        setPreviewDoc({
                          title: `Council Request Form — ${req.requestNo}`,
                          fileName: req.formFileName || 'council-request-form',
                          url: docUrl,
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
                      tone: 'accent',
                      onClick: () => {
                        if (!nextApproval) return;
                        setDecisionComment('');
                        setDecisionTarget({ req, mode: 'approve', nextStatus: nextApproval });
                      },
                    },
                    {
                      label: 'Issue Stock (Atomic)',
                      icon: <PackageMinus className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !canIssueNow,
                      tone: 'accent',
                      onClick: () => openIssueDrawer(req),
                    },
                    {
                      label: 'Reject Request',
                      icon: <XCircle className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !canReject,
                      tone: 'danger',
                      onClick: () => {
                        setDecisionComment('');
                        setDecisionTarget({ req, mode: 'reject', nextStatus: 'rejected' });
                      },
                    },
                    {
                      label: 'Cancel Request',
                      icon: <Ban className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      hidden: !canCancelReq,
                      tone: 'danger',
                      onClick: () => {
                        setDecisionComment('');
                        setDecisionTarget({ req, mode: 'cancel', nextStatus: 'cancelled' });
                      },
                    },
                  ];

                  return (
                    <tr key={req.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      {visibleColumns.date && (
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatDate(req.createdAt, dateFmt, tz)}
                        </td>
                      )}
                      {visibleColumns.requestNo && (
                        <td className="whitespace-nowrap px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => setDetailTarget(req)}
                            className="font-mono font-semibold text-[#17294B] hover:text-[#009C91] hover:underline dark:text-teal-400"
                          >
                            {req.requestNo}
                          </button>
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
                          {req.rejectionReason && (
                            <p className="mt-0.5 truncate text-[11px] text-red-600 dark:text-red-400">
                              Reason: {req.rejectionReason}
                            </p>
                          )}
                          {!req.rejectionReason && req.notes && (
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
                      {visibleColumns.progress && (
                        <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {req.totalRequestedQty !== undefined
                            ? `${req.totalIssuedQty ?? 0} / ${req.totalRequestedQty}`
                            : '—'}
                        </td>
                      )}
                      {visibleColumns.councilForm && (
                        <td className="whitespace-nowrap px-4 py-3.5">
                          {formSt === 'uploaded' && docUrl ? (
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

      {/* Request Detail & Approval Timeline Drawer */}
      <SideDrawer
        isOpen={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        title={detailTarget ? `Request ${detailTarget.requestNo}` : 'Request Details'}
        subtitle={
          detailTarget
            ? `${detailTarget.departmentName} · Requested by ${detailTarget.requestedByName}`
            : undefined
        }
        size="lg"
      >
        {detailTarget && (
          <div className="space-y-6 text-xs">
            <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <p className="text-slate-500">Current Stage</p>
                <div className="mt-1">
                  <StatusPill
                    tone={(STATUS_META[detailTarget.status] || STATUS_META.submitted).tone}
                    label={(STATUS_META[detailTarget.status] || STATUS_META.submitted).label}
                  />
                </div>
              </div>
              <div>
                <p className="text-slate-500">Submitted On</p>
                <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {formatDateTime(detailTarget.createdAt, dateFmt, tz)}
                </p>
              </div>
              {detailTarget.approvedByName && (
                <div>
                  <p className="text-slate-500">Last Approved By</p>
                  <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                    {detailTarget.approvedByName}
                  </p>
                </div>
              )}
              {canViewCosts && (
                <div>
                  <p className="text-slate-500">Estimated Total</p>
                  <p className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {formatCurrency(
                      detailTarget.totalEstimatedValue || 0,
                      appConfig.currencySymbol,
                      appConfig.currencyPosition
                    )}
                  </p>
                </div>
              )}
            </div>

            {detailTarget.lines && detailTarget.lines.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Requested Line Items
                </h4>
                <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-800/80">
                      <tr>
                        <th className="px-3 py-2">Item</th>
                        <th className="px-3 py-2 text-right">Requested</th>
                        <th className="px-3 py-2 text-right">Issued</th>
                        <th className="px-3 py-2 text-right">Remaining</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {detailTarget.lines.map((line) => (
                        <tr key={line.itemId}>
                          <td className="px-3 py-2">
                            <button
                              type="button"
                              onClick={() => {
                                setDetailTarget(null);
                                onViewItem(line.itemId);
                              }}
                              className="font-medium text-[#17294B] hover:underline dark:text-teal-400"
                            >
                              {line.itemCode} — {line.itemName}
                            </button>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {line.requestedQty} {line.unitName}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            {line.issuedQty}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                            {Math.max(0, line.requestedQty - line.issuedQty)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Approval &amp; Issuance Audit Trail
              </h4>
              {(!detailTarget.approvalHistory || detailTarget.approvalHistory.length === 0) ? (
                <p className="text-slate-500">No workflow transitions logged yet.</p>
              ) : (
                <ol className="space-y-2.5">
                  {detailTarget.approvalHistory.map((h, idx) => (
                    <li
                      key={`${h.timestampIso}_${idx}`}
                      className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          {h.action.replace('_', ' ').toUpperCase()} · {h.actorName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {formatDateTime(h.timestampIso, dateFmt, tz)}
                        </span>
                      </div>
                      {h.comment && (
                        <p className="mt-1 text-slate-600 dark:text-slate-300">{h.comment}</p>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        )}
      </SideDrawer>

      {/* Approve / Reject / Cancel Decision Drawer */}
      <SideDrawer
        isOpen={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={
          decisionTarget?.mode === 'approve'
            ? `Approve ${decisionTarget.req.requestNo}`
            : decisionTarget?.mode === 'reject'
              ? `Reject ${decisionTarget.req.requestNo}`
              : `Cancel ${decisionTarget?.req.requestNo || 'Request'}`
        }
        subtitle={
          decisionTarget
            ? `${decisionTarget.req.departmentName} · ${decisionTarget.req.requestedByName}`
            : undefined
        }
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setDecisionTarget(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Close
            </button>
            <button
              type="submit"
              form="request-decision-form"
              disabled={decisionBusy}
              className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
                decisionTarget?.mode === 'approve'
                  ? 'bg-[#17294B] hover:bg-[#20385F]'
                  : 'bg-red-600 hover:bg-red-700'
              }`}
            >
              {decisionBusy
                ? 'Saving...'
                : decisionTarget?.mode === 'approve'
                  ? 'Confirm Approval'
                  : decisionTarget?.mode === 'reject'
                    ? 'Confirm Rejection'
                    : 'Confirm Cancellation'}
            </button>
          </>
        }
      >
        {decisionTarget && (
          <form id="request-decision-form" onSubmit={handleConfirmDecision} className="space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs dark:border-slate-800 dark:bg-slate-950">
              <p className="font-semibold text-slate-800 dark:text-slate-200">
                {decisionTarget.req.itemsSummary}
              </p>
              <p className="mt-1 text-slate-500">
                Target stage: {STATUS_META[decisionTarget.nextStatus]?.label || decisionTarget.nextStatus}
              </p>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {decisionTarget.mode === 'reject'
                  ? 'Rejection Reason *'
                  : 'Decision Comment / Notes (Optional)'}
              </label>
              <textarea
                rows={3}
                required={decisionTarget.mode === 'reject'}
                value={decisionComment}
                onChange={(e) => setDecisionComment(e.target.value)}
                placeholder={
                  decisionTarget.mode === 'reject'
                    ? 'State why this stock request is rejected...'
                    : 'Optional approval remarks...'
                }
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </form>
        )}
      </SideDrawer>

      {/* Atomic Stock Issuance Drawer */}
      <SideDrawer
        isOpen={Boolean(issueTarget)}
        onClose={() => setIssueTarget(null)}
        title={issueTarget ? `Issue Stock for ${issueTarget.requestNo}` : 'Issue Stock'}
        subtitle={
          issueTarget
            ? `${issueTarget.departmentName} · Requested by ${issueTarget.requestedByName}`
            : undefined
        }
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setIssueTarget(null)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="issue-request-stock-form"
              disabled={issuing}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
            >
              <PackageMinus className="h-4 w-4" strokeWidth={1.75} />
              {issuing ? 'Posting Issue...' : 'Confirm Atomic Issue'}
            </button>
          </>
        }
      >
        {issueTarget && (
          <form id="issue-request-stock-form" onSubmit={handleConfirmIssueStock} className="space-y-5">
            {issueError && (
              <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                <p>{issueError}</p>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Issue Voucher Ref *
                </label>
                <input
                  type="text"
                  required
                  value={issueRefNo}
                  onChange={(e) => setIssueRefNo(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Issue Date *
                </label>
                <input
                  type="date"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Given By (Store Officer) *
                </label>
                <input
                  type="text"
                  required
                  value={issueGivenBy}
                  onChange={(e) => setIssueGivenBy(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Taken By (Recipient) *
                </label>
                <input
                  type="text"
                  required
                  value={issueTakenBy}
                  onChange={(e) => setIssueTakenBy(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                Line Quantities to Issue
              </h4>
              <div className="space-y-2.5">
                {(issueTarget.lines ?? []).map((rl) => {
                  const item = items.find((i) => i.id === rl.itemId);
                  const available = item?.currentQty ?? 0;
                  const remaining = Math.max(0, rl.requestedQty - rl.issuedQty);
                  return (
                    <div
                      key={rl.itemId}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950"
                    >
                      <div className="min-w-0 flex-1 text-xs">
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {rl.itemCode} — {rl.itemName}
                        </p>
                        <p className="mt-0.5 text-slate-500">
                          Requested: {rl.requestedQty} · Issued: {rl.issuedQty} · Remaining:{' '}
                          <strong>{remaining}</strong> · Store Available:{' '}
                          <strong className={available < remaining ? 'text-amber-700' : ''}>
                            {available} {rl.unitName}
                          </strong>
                        </p>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={Math.min(remaining, available)}
                        step="1"
                        disabled={remaining <= 0}
                        value={issueQuantities[rl.itemId] ?? '0'}
                        onChange={(e) =>
                          setIssueQuantities((prev) => ({ ...prev, [rl.itemId]: e.target.value }))
                        }
                        aria-label={`Issue qty for ${rl.itemName}`}
                        className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-right font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </form>
        )}
      </SideDrawer>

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
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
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
                Filled Council Form File (PDF, Image, DOCX, XLSX max 10 MB) *
              </label>
              <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Upload className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
                  <span>{attachFile ? 'Change File' : 'Choose Filled Form'}</span>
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
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Uploads securely to Firebase Storage and updates this requisition to Form Uploaded.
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
