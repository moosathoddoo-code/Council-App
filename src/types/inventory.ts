export type RoleId =
  | 'administrator'
  | 'council_executive'
  | 'assistant_council_executive'
  | 'admin_officer'
  | 'financial_officer'
  | 'procurement_officer'
  | 'auditor';

export type ModuleKey =
  | 'dashboard'
  | 'inventory'
  | 'stockIn'
  | 'stockOut'
  | 'requests'
  | 'suppliers'
  | 'stockCount'
  | 'reports'
  | 'administration';

export interface RolePermissions {
  dashboard: {
    view: boolean;
    export: boolean;
  };
  inventory: {
    view: boolean;
    viewCosts: boolean;
    create: boolean;
    edit: boolean;
    archive: boolean;
    export: boolean;
  };
  stockIn: {
    view: boolean;
    create: boolean;
    edit: boolean;
    archive: boolean;
    export: boolean;
  };
  stockOut: {
    view: boolean;
    create: boolean;
    edit: boolean;
    archive: boolean;
    export: boolean;
  };
  requests: {
    view: boolean;
    viewAll: boolean;
    create: boolean;
    edit: boolean;
    approve: boolean;
    approveHighValue: boolean;
    export: boolean;
  };
  suppliers: {
    view: boolean;
    create: boolean;
    edit: boolean;
    archive: boolean;
    export: boolean;
  };
  stockCount: {
    view: boolean;
    create: boolean;
    edit: boolean;
    approve: boolean;
    export: boolean;
  };
  reports: {
    view: boolean;
    viewFinancial: boolean;
    export: boolean;
  };
  administration: {
    view: boolean;
    manageUsers: boolean;
    manageRoles: boolean;
    manageSettings: boolean;
    viewAuditLogs: boolean;
  };
}

export interface RoleDefinition {
  id: RoleId;
  name: string;
  description: string;
  isSystem: boolean;
  orgId: string;
  permissions: RolePermissions;
  updatedAt?: unknown;
}

export type DateFormatOption = 'DD MMM YYYY' | 'DD/MM/YYYY' | 'YYYY-MM-DD';

export interface ApprovalWorkflowConfig {
  requireDepartmentApproval: boolean;
  requireExecutiveForHighValue: boolean;
}

export interface AppPublicConfig {
  initialized: boolean;
  councilName: string;
  councilSubtitle?: string;
  logoDataUrl?: string;
  logoStoragePath?: string;
  address?: string;
  contactEmail?: string;
  contactPhone?: string;
  currencySymbol: string;
  currencyPosition?: 'before' | 'after';
  dateFormat?: DateFormatOption;
  timeZone?: string;
  highValueThreshold: number;
  lowStockAlertDays: number;
  approvalWorkflow?: ApprovalWorkflowConfig;
  updatedAt?: unknown;
}

export interface UserProfile {
  uid: string;
  email: string;
  fullName: string;
  role: RoleId;
  departmentId: string;
  departmentName: string;
  status: 'active' | 'inactive';
  isSample: boolean;
  orgId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
  lastLoginAt?: unknown;
}

export interface UserDirectoryEntry {
  uid: string;
  fullName: string;
  role: RoleId;
  departmentId: string;
  departmentName: string;
  status: 'active' | 'inactive';
  isSample: boolean;
  orgId: string;
  updatedAt?: unknown;
}

export interface MasterLookup {
  id: string;
  name: string;
  code?: string;
  description?: string;
  isActive: boolean;
  isSample: boolean;
  orgId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface InventoryItem {
  id: string;
  itemCode: string;
  name: string;
  categoryId: string;
  categoryName: string;
  description?: string;
  unitId: string;
  unitName: string;
  currentQty: number;
  reorderLevel: number;
  locationId: string;
  locationName: string;
  supplierId?: string;
  supplierName?: string;
  poNumber?: string;
  poFileName?: string;
  poFileDataUrl?: string;
  poStoragePath?: string;
  poFileUrl?: string;
  poMimeType?: string;
  poFileSize?: number;
  trackExpiry: boolean;
  expiryDate?: string;
  photoUrl?: string;
  photoStoragePath?: string;
  lastMovementId?: string;
  isArchived: boolean;
  isSample: boolean;
  orgId: string;
  createdByUid: string;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ItemCost {
  itemId: string;
  unitCost: number;
  isSample: boolean;
  orgId: string;
  updatedByUid: string;
  updatedAt?: unknown;
}

export interface ItemWithCost extends InventoryItem {
  unitCost?: number;
}

export type StockMovementType =
  | 'initial'
  | 'stock_in'
  | 'stock_out'
  | 'adjustment'
  | 'transfer';

export interface StockMovement {
  id: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  movementType: StockMovementType;
  quantityChange: number;
  previousQty: number;
  newQty: number;
  unitName: string;
  departmentName?: string;
  supplierName?: string;
  recipientName?: string;
  referenceNo?: string;
  purchaseOrderId?: string;
  requestId?: string;
  stockCountId?: string;
  fromLocationId?: string;
  fromLocationName?: string;
  toLocationId?: string;
  toLocationName?: string;
  idempotencyKey?: string;
  reason: string;
  notes?: string;
  performedByUid: string;
  performedByName: string;
  effectiveDate?: string;
  poStatus?: 'uploaded' | 'pending';
  poNumber?: string;
  poFileName?: string;
  poFileDataUrl?: string;
  poStoragePath?: string;
  poFileUrl?: string;
  poMimeType?: string;
  poFileSize?: number;
  isSample: boolean;
  orgId: string;
  createdAt?: unknown;
}

export type StockRequestStatus =
  | 'draft'
  | 'submitted'
  | 'pending_dept_approval'
  | 'section_approved'
  | 'secretary_approved'
  | 'president_approved'
  | 'approved'
  | 'partially_issued'
  | 'issued'
  | 'completed'
  | 'rejected'
  | 'cancelled';

export interface StockRequestLine {
  itemId: string;
  itemCode: string;
  itemName: string;
  unitName: string;
  requestedQty: number;
  issuedQty: number;
  unitCost?: number;
}

export interface StockRequestApprovalEntry {
  action: string;
  fromStatus: StockRequestStatus;
  toStatus: StockRequestStatus;
  actorUid: string;
  actorName: string;
  actorRole: RoleId;
  comment?: string;
  timestampIso: string;
}

export interface StockRequest {
  id: string;
  requestNo: string;
  departmentId: string;
  departmentName: string;
  requestedByUid: string;
  requestedByName: string;
  createdByUid?: string;
  status: StockRequestStatus;
  totalEstimatedValue: number;
  itemCount: number;
  itemsSummary?: string;
  lines?: StockRequestLine[];
  approvalHistory?: StockRequestApprovalEntry[];
  approvedByUid?: string;
  approvedByName?: string;
  approvedAtIso?: string;
  rejectionReason?: string;
  totalRequestedQty?: number;
  totalIssuedQty?: number;
  notes?: string;
  formStatus?: 'uploaded' | 'pending';
  formFileName?: string;
  formFileDataUrl?: string;
  formStoragePath?: string;
  formFileUrl?: string;
  formMimeType?: string;
  formFileSize?: number;
  isSample: boolean;
  orgId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SupplierRecord {
  id: string;
  name: string;
  code: string;
  contactPerson?: string;
  phone?: string;
  email?: string;
  address?: string;
  tinNumber?: string;
  notes?: string;
  isActive: boolean;
  isSample: boolean;
  orgId: string;
  createdByUid: string;
  updatedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type PurchaseOrderStatus =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'ordered'
  | 'partially_received'
  | 'received'
  | 'cancelled';

export interface PurchaseOrderLine {
  itemId: string;
  itemCode: string;
  itemName: string;
  unitName: string;
  orderedQty: number;
  receivedQty: number;
  unitCost: number;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  supplierId: string;
  supplierName: string;
  status: PurchaseOrderStatus;
  orderDate: string;
  expectedDeliveryDate?: string;
  supplierReference?: string;
  quotationRef?: string;
  notes?: string;
  lines: PurchaseOrderLine[];
  totalOrderedQty: number;
  totalReceivedQty: number;
  totalAmount: number;
  attachmentFileName?: string;
  attachmentStoragePath?: string;
  attachmentUrl?: string;
  attachmentDataUrl?: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAtIso?: string;
  createdByUid: string;
  createdByName: string;
  isSample: boolean;
  orgId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type StockCountStatus = 'draft' | 'pending_approval' | 'approved' | 'rejected';

export interface StockCountLine {
  itemId: string;
  itemCode: string;
  itemName: string;
  unitName: string;
  expectedQty: number;
  countedQty: number;
  variance: number;
  reason?: string;
}

export interface StockCountRecord {
  id: string;
  countNo: string;
  countDate: string;
  locationId: string;
  locationName: string;
  status: StockCountStatus;
  notes?: string;
  lines: StockCountLine[];
  totalVarianceUnits: number;
  performedByUid: string;
  performedByName: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAtIso?: string;
  isSample: boolean;
  orgId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  action: string;
  module: string;
  targetId?: string;
  targetLabel?: string;
  referenceNo?: string;
  reason?: string;
  previousValues?: string;
  newValues?: string;
  details: string;
  actorUid: string;
  actorName: string;
  actorRole: RoleId;
  isSample: boolean;
  orgId: string;
  createdAt?: unknown;
}

export interface AppNotification {
  id: string;
  recipientUid?: string;
  title: string;
  message: string;
  type: 'info' | 'warning' | 'success' | 'alert';
  linkModule?: string;
  targetId?: string;
  isRead: boolean;
  isSample: boolean;
  orgId: string;
  createdAt?: unknown;
}

export type AppRoute =
  | 'dashboard'
  | 'inventory'
  | 'inventory-detail'
  | 'stock-in'
  | 'stock-out'
  | 'requests'
  | 'suppliers'
  | 'stock-count'
  | 'reports'
  | 'admin-users'
  | 'admin-roles'
  | 'admin-settings'
  | 'admin-audit'
  | 'help';

export type HistoryWindowRange = '90d' | '1y' | 'all';

export interface HistoryPaginationState {
  range: HistoryWindowRange;
  onRangeChange: (range: HistoryWindowRange) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
}

export interface OlderRecordsToggleState {
  showOlder: boolean;
  onToggleShowOlder: () => void;
}

export type SequentialCounterPrefix = 'GRN' | 'ISS' | 'ADJ' | 'TRF' | 'CNT' | 'REQ' | 'PO';

export interface CounterRecord {
  id: string;
  prefix: SequentialCounterPrefix;
  year: number;
  lastNumber: number;
  orgId: string;
  updatedAt?: unknown;
}

