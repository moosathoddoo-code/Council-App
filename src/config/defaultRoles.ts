import type { RoleDefinition, RoleId } from '@/src/types/inventory';

export const ROLE_ORDER: RoleId[] = [
  'administrator',
  'council_executive',
  'assistant_council_executive',
  'admin_officer',
  'financial_officer',
  'procurement_officer',
  'auditor',
];

export const LEGACY_ROLE_MAP: Record<string, RoleId> = {
  administrator: 'administrator',
  council_executive: 'council_executive',
  assistant_council_executive: 'assistant_council_executive',
  admin_officer: 'admin_officer',
  financial_officer: 'financial_officer',
  procurement_officer: 'procurement_officer',
  auditor: 'auditor',
  president: 'council_executive',
  secretary: 'assistant_council_executive',
  finance_officer: 'financial_officer',
  store_keeper: 'procurement_officer',
  department_head: 'admin_officer',
  staff_member: 'admin_officer',
};

export function normalizeRoleId(role: string | undefined | null): RoleId {
  if (!role) return 'admin_officer';
  return LEGACY_ROLE_MAP[role] ?? 'admin_officer';
}

export const DEFAULT_ROLES: RoleDefinition[] = [
  {
    id: 'administrator',
    name: 'Administrator',
    description:
      'Full access across all information, statistics, operational modules, user accounts, role permissions, system settings, and audit logs.',
    isSystem: true,
    orgId: 'council',
    permissions: {
      dashboard: { view: true, export: true },
      inventory: { view: true, viewCosts: true, create: true, edit: true, archive: true, export: true },
      stockIn: { view: true, create: true, edit: true, archive: true, export: true },
      stockOut: { view: true, create: true, edit: true, archive: true, export: true },
      requests: { view: true, viewAll: true, create: true, edit: true, approve: true, approveHighValue: true, export: true },
      suppliers: { view: true, create: true, edit: true, archive: true, export: true },
      stockCount: { view: true, create: true, edit: true, approve: true, export: true },
      reports: { view: true, viewFinancial: true, export: true },
      administration: { view: true, manageUsers: true, manageRoles: true, manageSettings: true, viewAuditLogs: true },
    },
  },
  {
    id: 'council_executive',
    name: 'Council Executive',
    description:
      'Executive access to all council inventory information, statistics, financial valuations, reports, and high-value stock approvals.',
    isSystem: true,
    orgId: 'council',
    permissions: {
      dashboard: { view: true, export: true },
      inventory: { view: true, viewCosts: true, create: true, edit: true, archive: false, export: true },
      stockIn: { view: true, create: true, edit: true, archive: false, export: true },
      stockOut: { view: true, create: true, edit: true, archive: false, export: true },
      requests: { view: true, viewAll: true, create: true, edit: true, approve: true, approveHighValue: true, export: true },
      suppliers: { view: true, create: true, edit: true, archive: false, export: true },
      stockCount: { view: true, create: false, edit: false, approve: true, export: true },
      reports: { view: true, viewFinancial: true, export: true },
      administration: { view: true, manageUsers: false, manageRoles: false, manageSettings: false, viewAuditLogs: true },
    },
  },
  {
    id: 'assistant_council_executive',
    name: 'Assistant Council Executive',
    description:
      'Executive access to all council inventory information, statistics, financial reports, supplier oversight, and request approvals.',
    isSystem: true,
    orgId: 'council',
    permissions: {
      dashboard: { view: true, export: true },
      inventory: { view: true, viewCosts: true, create: true, edit: true, archive: false, export: true },
      stockIn: { view: true, create: true, edit: true, archive: false, export: true },
      stockOut: { view: true, create: true, edit: true, archive: false, export: true },
      requests: { view: true, viewAll: true, create: true, edit: true, approve: true, approveHighValue: false, export: true },
      suppliers: { view: true, create: true, edit: true, archive: true, export: true },
      stockCount: { view: true, create: false, edit: false, approve: true, export: true },
      reports: { view: true, viewFinancial: true, export: true },
      administration: { view: true, manageUsers: false, manageRoles: false, manageSettings: false, viewAuditLogs: true },
    },
  },
  {
    id: 'admin_officer',
    name: 'Admin Officer',
    description:
      'Operational access to Inventory Catalogue, Stock In, Stock Out, Stock Requests, Purchase Orders & Suppliers, and Stock Count & Adjustments without statistics or reports.',
    isSystem: true,
    orgId: 'council',
    permissions: {
      dashboard: { view: false, export: false },
      inventory: { view: true, viewCosts: false, create: true, edit: true, archive: false, export: false },
      stockIn: { view: true, create: true, edit: true, archive: false, export: false },
      stockOut: { view: true, create: true, edit: true, archive: false, export: false },
      requests: { view: true, viewAll: false, create: true, edit: true, approve: false, approveHighValue: false, export: false },
      suppliers: { view: true, create: true, edit: true, archive: false, export: false },
      stockCount: { view: true, create: true, edit: true, approve: false, export: false },
      reports: { view: false, viewFinancial: false, export: false },
      administration: { view: false, manageUsers: false, manageRoles: false, manageSettings: false, viewAuditLogs: false },
    },
  },
  {
    id: 'financial_officer',
    name: 'Financial Officer',
    description:
      'Operational access to Inventory Catalogue, Stock In, Stock Out, Stock Requests, Purchase Orders & Suppliers, and Stock Count & Adjustments without executive statistics or reports.',
    isSystem: true,
    orgId: 'council',
    permissions: {
      dashboard: { view: false, export: false },
      inventory: { view: true, viewCosts: false, create: true, edit: true, archive: false, export: false },
      stockIn: { view: true, create: true, edit: true, archive: false, export: false },
      stockOut: { view: true, create: true, edit: true, archive: false, export: false },
      requests: { view: true, viewAll: false, create: true, edit: true, approve: false, approveHighValue: false, export: false },
      suppliers: { view: true, create: true, edit: true, archive: false, export: false },
      stockCount: { view: true, create: true, edit: true, approve: false, export: false },
      reports: { view: false, viewFinancial: false, export: false },
      administration: { view: false, manageUsers: false, manageRoles: false, manageSettings: false, viewAuditLogs: false },
    },
  },
  {
    id: 'procurement_officer',
    name: 'Procurement Officer',
    description:
      'Operational access to Inventory Catalogue, Stock In, Stock Out, Stock Requests, Purchase Orders & Suppliers, and Stock Count & Adjustments without executive statistics or reports.',
    isSystem: true,
    orgId: 'council',
    permissions: {
      dashboard: { view: false, export: false },
      inventory: { view: true, viewCosts: false, create: true, edit: true, archive: false, export: false },
      stockIn: { view: true, create: true, edit: true, archive: false, export: false },
      stockOut: { view: true, create: true, edit: true, archive: false, export: false },
      requests: { view: true, viewAll: false, create: true, edit: true, approve: false, approveHighValue: false, export: false },
      suppliers: { view: true, create: true, edit: true, archive: false, export: false },
      stockCount: { view: true, create: true, edit: true, approve: false, export: false },
      reports: { view: false, viewFinancial: false, export: false },
      administration: { view: false, manageUsers: false, manageRoles: false, manageSettings: false, viewAuditLogs: false },
    },
  },
  {
    id: 'auditor',
    name: 'Read-only Auditor',
    description:
      'Read-only oversight of inventory, stock movements, procurement, reports, and immutable audit logs without edit, create, or approval rights.',
    isSystem: true,
    orgId: 'council',
    permissions: {
      dashboard: { view: true, export: true },
      inventory: { view: true, viewCosts: true, create: false, edit: false, archive: false, export: true },
      stockIn: { view: true, create: false, edit: false, archive: false, export: true },
      stockOut: { view: true, create: false, edit: false, archive: false, export: true },
      requests: { view: true, viewAll: true, create: false, edit: false, approve: false, approveHighValue: false, export: true },
      suppliers: { view: true, create: false, edit: false, archive: false, export: true },
      stockCount: { view: true, create: false, edit: false, approve: false, export: true },
      reports: { view: true, viewFinancial: true, export: true },
      administration: { view: true, manageUsers: false, manageRoles: false, manageSettings: false, viewAuditLogs: true },
    },
  },
];

export interface RoleHelpGuide {
  summary: string;
  responsibilities: string[];
  quickTips: string[];
}

export const ROLE_HELP_GUIDES: Record<RoleId, RoleHelpGuide> = {
  administrator: {
    summary:
      'As Administrator, you have full access across all inventory modules, council statistics, reports, user accounts, role permissions, and audit logs.',
    responsibilities: [
      'Create and manage staff accounts, assign roles and departments, and reset passwords safely.',
      'Configure module and action permissions in the Role Permissions Matrix.',
      'Monitor council-wide statistics, date-range reports, and immutable audit trails.',
    ],
    quickTips: [
      'Items are archived rather than permanently deleted so audit history remains intact.',
      'Use CSV Import inside Inventory to bulk-onboard council stock records.',
      'Inactive staff accounts are blocked immediately upon sign-in.',
    ],
  },
  council_executive: {
    summary:
      'As Council Executive, you have full visibility across council stock levels, statistics, financial valuations, date-range reports, and high-value request approvals.',
    responsibilities: [
      'Monitor total stock valuation, low-stock risks, and usage statistics on the Dashboard.',
      'Review and approve stock requisitions across all council departments.',
      'Generate and export inventory and financial reports for any date range.',
    ],
    quickTips: [
      'Click any item in Needs Attention on the Dashboard to inspect its movement history.',
      'All dates follow the official DD MMM YYYY format for council minutes and reports.',
    ],
  },
  assistant_council_executive: {
    summary:
      'As Assistant Council Executive, you have full access to all council inventory records, statistics, valuations, reports, supplier records, and request approvals.',
    responsibilities: [
      'Inspect inventory stock levels, unit costs, storage locations, and executive analytics.',
      'Approve or review departmental stock requests and oversee supplier purchase orders.',
      'Run and export custom date-range inventory and valuation reports.',
    ],
    quickTips: [
      'Use the category and status filters in Inventory to isolate Low Stock items.',
      'Print QR and barcode labels directly from any Item Detail page.',
    ],
  },
  admin_officer: {
    summary:
      'As Admin Officer, you manage daily store operations across Inventory Catalogue, Stock In, Stock Out, Stock Requests, Purchase Orders & Suppliers, and Stock Count & Adjustments.',
    responsibilities: [
      'Maintain the Inventory Catalogue, record Stock In receipts with PO documents, and issue Stock Out items.',
      'Submit and manage departmental Stock Requests with filled council request forms.',
      'Track Purchase Orders & Suppliers and perform Stock Count & Adjustments.',
    ],
    quickTips: [
      'Items with fewer than 5 units in stock are automatically highlighted in Inventory.',
      'Always attach the PO document on Stock In or mark it as pending for follow-up.',
    ],
  },
  financial_officer: {
    summary:
      'As Financial Officer, you have operational access to Inventory Catalogue, Stock In, Stock Out, Stock Requests, Purchase Orders & Suppliers, and Stock Count & Adjustments.',
    responsibilities: [
      'Review Purchase Orders & Suppliers and verify PO numbers and uploaded PO documents on Stock In.',
      'Monitor Inventory Catalogue quantities, Stock Out records, and Stock Count adjustments.',
      'Submit and track departmental Stock Requests with supporting council forms.',
    ],
    quickTips: [
      'Use the PO Status filter in Stock In to quickly find deliveries still marked as Pending PO.',
      'Every stock movement is recorded with date, reference, and staff details.',
    ],
  },
  procurement_officer: {
    summary:
      'As Procurement Officer, you operate across Inventory Catalogue, Stock In, Stock Out, Stock Requests, Purchase Orders & Suppliers, and Stock Count & Adjustments.',
    responsibilities: [
      'Register new inventory items with PO numbers, receive Stock In deliveries, and attach PO documents.',
      'Issue Stock Out items recording both the issuing officer and the recipient taking the item.',
      'Manage Purchase Orders & Suppliers, process Stock Requests, and conduct Stock Counts.',
    ],
    quickTips: [
      'Every stock change automatically logs an immutable movement entry with your name and date.',
      'Check highlighted low-stock items (below 5 units) in the Inventory Catalogue for reordering.',
    ],
  },
  auditor: {
    summary:
      'As Read-only Auditor, you can inspect inventory records, financial valuations, stock movements, procurement records, reports, and immutable audit trails without modifying data.',
    responsibilities: [
      'Review stock ledger balances, purchase orders, and departmental request approval histories.',
      'Audit stock adjustments, variance approvals, and administrative activity in the Audit Log.',
      'Export inventory, valuation, and movement reports for council compliance reviews.',
    ],
    quickTips: [
      'All edit, create, and approval actions are disabled for Read-only Auditor accounts.',
      'Filter the Audit Log by module, actor, or reference number to trace any transaction.',
    ],
  },
};
