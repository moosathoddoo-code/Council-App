import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Download,
  Printer,
  ArrowDownLeft,
  ArrowUpRight,
  Layers,
  Building2,
  FileText,
  FileSpreadsheet,
  ClipboardList,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import {
  daysUntil,
  exportReportToPdf,
  exportRowsToFile,
  formatCurrency,
  formatDate,
  formatDateTime,
  getStockStatus,
  getStockStatusLabel,
  isDateWithinRange,
  isLowStockUnderFive,
  toIsoDateLocal,
} from '@/src/utils/dateFormat';
import { CouncilEmblem } from '@/src/components/common/CouncilEmblem';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { HistoryWindowControls } from '@/src/components/common/QueryWindowBar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { StatusBadge, StatusPill } from '@/src/components/common/StatusBadge';
import type {
  AuditLog,
  HistoryPaginationState,
  ItemWithCost,
  MasterLookup,
  OlderRecordsToggleState,
  PurchaseOrder,
  StockMovement,
  StockMovementType,
  StockRequest,
} from '@/src/types/inventory';

type ReportTab =
  | 'movements'
  | 'item_summary'
  | 'department_usage'
  | 'stock_status'
  | 'procurement'
  | 'requests'
  | 'audit';

interface ReportsViewProps {
  items: ItemWithCost[];
  movements: StockMovement[];
  categories: MasterLookup[];
  departments: MasterLookup[];
  locations: MasterLookup[];
  purchaseOrders?: PurchaseOrder[];
  requests?: StockRequest[];
  auditLogs?: AuditLog[];
  movementsWindow?: HistoryPaginationState;
  auditWindow?: HistoryPaginationState;
  requestsWindow?: OlderRecordsToggleState;
  poWindow?: OlderRecordsToggleState;
  onViewItem: (itemId: string) => void;
}

export function ReportsView({
  items,
  movements,
  categories,
  departments,
  locations,
  purchaseOrders = [],
  requests = [],
  auditLogs = [],
  movementsWindow,
  auditWindow,
  requestsWindow,
  poWindow,
  onViewItem,
}: ReportsViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { showToast } = useToast();

  const canExport = hasPermission('reports', 'export');
  const canViewFinancial =
    hasPermission('reports', 'viewFinancial') || hasPermission('inventory', 'viewCosts');
  const canViewAudit = hasPermission('administration', 'viewAuditLogs');
  const canViewProcurement =
    hasPermission('suppliers', 'view') || userProfile?.role === 'administrator';

  const dateFmt = appConfig.dateFormat ?? 'DD MMM YYYY';
  const tz = appConfig.timeZone ?? 'Indian/Maldives';

  const [activeTab, setActiveTab] = useState<ReportTab>('movements');
  const [fromDate, setFromDate] = useState(() => {
    const todayIso = toIsoDateLocal(new Date(), tz);
    return `${todayIso.slice(0, 7)}-01`;
  });
  const [toDateFilter, setToDateFilter] = useState(() => toIsoDateLocal(new Date(), tz));
  const [movementTypeFilter, setMovementTypeFilter] = useState<'all' | StockMovementType>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [actorFilter, setActorFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    date: true,
    ref: true,
    type: true,
    item: true,
    prev: true,
    change: true,
    newQty: true,
    party: true,
    takenBy: true,
    givenBy: true,
    reason: true,
  });

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const uniqueMovementActors = useMemo(() => {
    const set = new Set<string>();
    movements.forEach((m) => {
      if (m.performedByName) set.add(m.performedByName);
    });
    auditLogs.forEach((a) => {
      if (a.actorName) set.add(a.actorName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [movements, auditLogs]);

  const applyPreset = (preset: 'today' | '7d' | 'month' | '30d' | 'year' | 'all') => {
    const today = new Date();
    const todayIso = toIsoDateLocal(today, tz);
    if (preset === 'today') {
      setFromDate(todayIso);
      setToDateFilter(todayIso);
    } else if (preset === '7d') {
      const start = new Date(today);
      start.setDate(start.getDate() - 6);
      setFromDate(toIsoDateLocal(start, tz));
      setToDateFilter(todayIso);
    } else if (preset === 'month') {
      setFromDate(`${todayIso.slice(0, 7)}-01`);
      setToDateFilter(todayIso);
    } else if (preset === '30d') {
      const start = new Date(today);
      start.setDate(start.getDate() - 29);
      setFromDate(toIsoDateLocal(start, tz));
      setToDateFilter(todayIso);
    } else if (preset === 'year') {
      setFromDate(`${todayIso.slice(0, 4)}-01-01`);
      setToDateFilter(todayIso);
    } else {
      setFromDate('');
      setToDateFilter('');
    }
    setPage(1);
  };

  const rangeLabel = useMemo(() => {
    if (fromDate && toDateFilter) {
      return `${formatDate(fromDate, dateFmt, tz)} to ${formatDate(toDateFilter, dateFmt, tz)}`;
    }
    if (fromDate) return `From ${formatDate(fromDate, dateFmt, tz)}`;
    if (toDateFilter) return `Up to ${formatDate(toDateFilter, dateFmt, tz)}`;
    return 'All Recorded Dates';
  }, [fromDate, toDateFilter, dateFmt, tz]);

  const filteredMovements = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return movements.filter((m) => {
      if (fromDate || toDateFilter) {
        if (!isDateWithinRange(m.effectiveDate || m.createdAt, fromDate, toDateFilter, tz)) {
          return false;
        }
      }
      if (movementTypeFilter !== 'all' && m.movementType !== movementTypeFilter) return false;
      if (departmentFilter !== 'all' && m.departmentName !== departmentFilter) return false;
      if (actorFilter !== 'all' && m.performedByName !== actorFilter) return false;
      const item = itemMap.get(m.itemId);
      if (categoryFilter !== 'all' && item?.categoryId !== categoryFilter) return false;
      if (locationFilter !== 'all' && item?.locationId !== locationFilter) return false;

      if (q) {
        const hit =
          m.itemCode.toLowerCase().includes(q) ||
          m.itemName.toLowerCase().includes(q) ||
          (m.referenceNo || '').toLowerCase().includes(q) ||
          (m.departmentName || '').toLowerCase().includes(q) ||
          (m.supplierName || '').toLowerCase().includes(q) ||
          (m.recipientName || '').toLowerCase().includes(q) ||
          m.performedByName.toLowerCase().includes(q) ||
          m.reason.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [
    movements,
    fromDate,
    toDateFilter,
    movementTypeFilter,
    departmentFilter,
    actorFilter,
    categoryFilter,
    locationFilter,
    searchTerm,
    itemMap,
    tz,
  ]);

  const rangeSummary = useMemo(() => {
    let unitsIn = 0;
    let unitsOut = 0;
    let valueIn = 0;
    let valueOut = 0;

    for (const m of filteredMovements) {
      const cost = itemMap.get(m.itemId)?.unitCost ?? 0;
      if (m.movementType === 'stock_in' || m.movementType === 'initial') {
        const qty = Math.max(0, m.quantityChange);
        unitsIn += qty;
        if (canViewFinancial) valueIn += qty * cost;
      } else if (m.movementType === 'stock_out') {
        const qty = Math.abs(m.quantityChange);
        unitsOut += qty;
        if (canViewFinancial) valueOut += qty * cost;
      }
    }

    return {
      totalMovements: filteredMovements.length,
      unitsIn,
      unitsOut,
      netChange: unitsIn - unitsOut,
      valueIn,
      valueOut,
    };
  }, [filteredMovements, itemMap, canViewFinancial]);

  const itemSummaryRows = useMemo(() => {
    const map = new Map<
      string,
      {
        itemId: string;
        itemCode: string;
        itemName: string;
        categoryName: string;
        unitName: string;
        inQty: number;
        outQty: number;
        adjQty: number;
        currentQty: number;
        unitCost: number;
      }
    >();

    for (const m of filteredMovements) {
      const item = itemMap.get(m.itemId);
      const cur = map.get(m.itemId) ?? {
        itemId: m.itemId,
        itemCode: m.itemCode,
        itemName: m.itemName,
        categoryName: item?.categoryName || '—',
        unitName: m.unitName,
        inQty: 0,
        outQty: 0,
        adjQty: 0,
        currentQty: item?.currentQty ?? m.newQty,
        unitCost: item?.unitCost ?? 0,
      };
      if (m.movementType === 'stock_in' || m.movementType === 'initial') {
        cur.inQty += Math.max(0, m.quantityChange);
      } else if (m.movementType === 'stock_out') {
        cur.outQty += Math.abs(m.quantityChange);
      } else if (m.movementType === 'adjustment') {
        cur.adjQty += m.quantityChange;
      }
      map.set(m.itemId, cur);
    }

    return Array.from(map.values()).sort((a, b) => a.itemCode.localeCompare(b.itemCode));
  }, [filteredMovements, itemMap]);

  const departmentRows = useMemo(() => {
    const map = new Map<
      string,
      { departmentName: string; issueCount: number; totalUnits: number; totalValue: number }
    >();
    for (const m of filteredMovements) {
      if (m.movementType !== 'stock_out') continue;
      const dept = m.departmentName || 'General Store';
      const cost = itemMap.get(m.itemId)?.unitCost ?? 0;
      const qty = Math.abs(m.quantityChange);
      const cur = map.get(dept) ?? {
        departmentName: dept,
        issueCount: 0,
        totalUnits: 0,
        totalValue: 0,
      };
      cur.issueCount += 1;
      cur.totalUnits += qty;
      if (canViewFinancial) cur.totalValue += qty * cost;
      map.set(dept, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.totalUnits - a.totalUnits);
  }, [filteredMovements, itemMap, canViewFinancial]);

  const stockStatusRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items
      .filter((it) => {
        if (it.isArchived) return false;
        if (categoryFilter !== 'all' && it.categoryId !== categoryFilter) return false;
        if (locationFilter !== 'all' && it.locationId !== locationFilter) return false;
        const st = getStockStatus(it.currentQty, it.reorderLevel);
        if (statusFilter === 'expiring') {
          const d = it.trackExpiry && it.expiryDate ? daysUntil(it.expiryDate, tz) : null;
          if (d === null || d > (appConfig.lowStockAlertDays || 30)) return false;
        } else if (statusFilter === 'under_five') {
          if (!isLowStockUnderFive(it.currentQty, it.isArchived)) return false;
        } else if (statusFilter !== 'all' && st !== statusFilter) {
          return false;
        }
        if (q) {
          const hit =
            it.itemCode.toLowerCase().includes(q) ||
            it.name.toLowerCase().includes(q) ||
            it.categoryName.toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => a.itemCode.localeCompare(b.itemCode));
  }, [
    items,
    categoryFilter,
    locationFilter,
    statusFilter,
    searchTerm,
    tz,
    appConfig.lowStockAlertDays,
  ]);

  const filteredPOs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return purchaseOrders.filter((po) => {
      if (fromDate || toDateFilter) {
        if (!isDateWithinRange(po.orderDate, fromDate, toDateFilter, tz)) return false;
      }
      if (q) {
        return (
          po.poNumber.toLowerCase().includes(q) ||
          po.supplierName.toLowerCase().includes(q) ||
          po.status.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [purchaseOrders, fromDate, toDateFilter, searchTerm, tz]);

  const filteredRequests = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return requests.filter((r) => {
      if (fromDate || toDateFilter) {
        if (!isDateWithinRange(r.createdAt, fromDate, toDateFilter, tz)) return false;
      }
      if (departmentFilter !== 'all' && r.departmentName !== departmentFilter) return false;
      if (q) {
        return (
          r.requestNo.toLowerCase().includes(q) ||
          r.departmentName.toLowerCase().includes(q) ||
          r.requestedByName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [requests, fromDate, toDateFilter, departmentFilter, searchTerm, tz]);

  const filteredAudit = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (fromDate || toDateFilter) {
        if (!isDateWithinRange(l.createdAt, fromDate, toDateFilter, tz)) return false;
      }
      if (actorFilter !== 'all' && l.actorName !== actorFilter) return false;
      if (q) {
        return (
          l.action.toLowerCase().includes(q) ||
          l.actorName.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q) ||
          (l.referenceNo || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [auditLogs, fromDate, toDateFilter, actorFilter, searchTerm, tz]);

  const totalInventoryValuation = useMemo(
    () => stockStatusRows.reduce((sum, it) => sum + (it.unitCost ?? 0) * it.currentQty, 0),
    [stockStatusRows]
  );

  const activeTotalCount =
    activeTab === 'movements'
      ? filteredMovements.length
      : activeTab === 'item_summary'
        ? itemSummaryRows.length
        : activeTab === 'department_usage'
          ? departmentRows.length
          : activeTab === 'stock_status'
            ? stockStatusRows.length
            : activeTab === 'procurement'
              ? filteredPOs.length
              : activeTab === 'requests'
                ? filteredRequests.length
                : filteredAudit.length;

  const totalPages = Math.max(1, Math.ceil(activeTotalCount / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const endIdx = safePage * pageSize;

  const pagedMovements = useMemo(
    () => filteredMovements.slice(startIdx, endIdx),
    [filteredMovements, startIdx, endIdx]
  );
  const pagedItemSummary = useMemo(
    () => itemSummaryRows.slice(startIdx, endIdx),
    [itemSummaryRows, startIdx, endIdx]
  );
  const pagedDepartments = useMemo(
    () => departmentRows.slice(startIdx, endIdx),
    [departmentRows, startIdx, endIdx]
  );
  const pagedStockStatus = useMemo(
    () => stockStatusRows.slice(startIdx, endIdx),
    [stockStatusRows, startIdx, endIdx]
  );
  const pagedPOs = useMemo(() => filteredPOs.slice(startIdx, endIdx), [filteredPOs, startIdx, endIdx]);
  const pagedRequests = useMemo(
    () => filteredRequests.slice(startIdx, endIdx),
    [filteredRequests, startIdx, endIdx]
  );
  const pagedAudit = useMemo(
    () => filteredAudit.slice(startIdx, endIdx),
    [filteredAudit, startIdx, endIdx]
  );

  const movementColumns: TableColumnOption[] = [
    { key: 'date', label: 'Date', visible: visibleColumns.date },
    { key: 'ref', label: 'Reference', visible: visibleColumns.ref },
    { key: 'type', label: 'Type', visible: visibleColumns.type },
    { key: 'item', label: 'Item', visible: visibleColumns.item },
    { key: 'prev', label: 'Previous Qty', visible: visibleColumns.prev },
    { key: 'change', label: 'Change', visible: visibleColumns.change },
    { key: 'newQty', label: 'New Qty', visible: visibleColumns.newQty },
    { key: 'party', label: 'Dept / Supplier / Transfer', visible: visibleColumns.party },
    { key: 'takenBy', label: 'Taken By', visible: visibleColumns.takenBy },
    { key: 'givenBy', label: 'Given / By', visible: visibleColumns.givenBy },
    { key: 'reason', label: 'Reason', visible: visibleColumns.reason },
  ];

  const handleToggleColumn = (key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const buildStructuredRowsForExport = (): {
    title: string;
    filePrefix: string;
    objects: Record<string, string | number>[];
    summary: string[];
  } => {
    if (activeTab === 'movements') {
      return {
        title: 'Stock Movements Ledger Report',
        filePrefix: 'movements-report',
        summary: [
          `Movements: ${rangeSummary.totalMovements}`,
          `Total In: +${rangeSummary.unitsIn}`,
          `Total Out: -${rangeSummary.unitsOut}`,
        ],
        objects: filteredMovements.map((m) => ({
          Date: formatDate(m.effectiveDate || m.createdAt, dateFmt, tz),
          Reference: m.referenceNo || '—',
          Type: m.movementType.replace('_', ' ').toUpperCase(),
          Code: m.itemCode,
          Item: m.itemName,
          Prev: m.previousQty,
          Change: m.quantityChange,
          New: m.newQty,
          Unit: m.unitName,
          'Party / Route':
            m.movementType === 'transfer'
              ? `${m.fromLocationName || ''} -> ${m.toLocationName || ''}`
              : m.departmentName || m.supplierName || '—',
          'Performed By': m.performedByName,
          Reason: m.reason,
        })),
      };
    }

    if (activeTab === 'item_summary') {
      return {
        title: 'Item In / Out & Adjustments Summary',
        filePrefix: 'item-summary-report',
        summary: [`Items in Range: ${itemSummaryRows.length}`],
        objects: itemSummaryRows.map((r) => {
          const base: Record<string, string | number> = {
            Code: r.itemCode,
            Item: r.itemName,
            Category: r.categoryName,
            Unit: r.unitName,
            'Stock In': r.inQty,
            'Stock Out': r.outQty,
            Adj: r.adjQty,
            'Current On Hand': r.currentQty,
          };
          if (canViewFinancial) {
            base[`Value (${appConfig.currencySymbol})`] = Number(
              (r.currentQty * r.unitCost).toFixed(2)
            );
          }
          return base;
        }),
      };
    }

    if (activeTab === 'department_usage') {
      return {
        title: 'Department Stock Usage Report',
        filePrefix: 'department-usage-report',
        summary: [`Departments: ${departmentRows.length}`],
        objects: departmentRows.map((d) => {
          const base: Record<string, string | number> = {
            Department: d.departmentName,
            Transactions: d.issueCount,
            'Units Issued': d.totalUnits,
          };
          if (canViewFinancial) {
            base[`Est. Value (${appConfig.currencySymbol})`] = Number(d.totalValue.toFixed(2));
          }
          return base;
        }),
      };
    }

    if (activeTab === 'stock_status') {
      return {
        title: 'Inventory Valuation & Stock Status Report',
        filePrefix: 'stock-status-report',
        summary: [
          `Active Items: ${stockStatusRows.length}`,
          ...(canViewFinancial
            ? [
                `Total Valuation: ${formatCurrency(
                  totalInventoryValuation,
                  appConfig.currencySymbol,
                  appConfig.currencyPosition
                )}`,
              ]
            : []),
        ],
        objects: stockStatusRows.map((it) => {
          const st = getStockStatusLabel(getStockStatus(it.currentQty, it.reorderLevel));
          const base: Record<string, string | number> = {
            Code: it.itemCode,
            Item: it.name,
            Category: it.categoryName,
            Location: it.locationName,
            Qty: it.currentQty,
            Reorder: it.reorderLevel,
            Status: st,
            Expiry:
              it.trackExpiry && it.expiryDate ? formatDate(it.expiryDate, dateFmt, tz) : 'N/A',
          };
          if (canViewFinancial) {
            const uc = it.unitCost ?? 0;
            base[`Unit Cost`] = Number(uc.toFixed(2));
            base[`Total (${appConfig.currencySymbol})`] = Number((uc * it.currentQty).toFixed(2));
          }
          return base;
        }),
      };
    }

    if (activeTab === 'procurement') {
      return {
        title: 'Purchase Orders & Procurement Report',
        filePrefix: 'procurement-report',
        summary: [`Purchase Orders: ${filteredPOs.length}`],
        objects: filteredPOs.map((po) => {
          const base: Record<string, string | number> = {
            'PO No': po.poNumber,
            Date: formatDate(po.orderDate, dateFmt, tz),
            Supplier: po.supplierName,
            Ordered: po.totalOrderedQty,
            Received: po.totalReceivedQty,
            Status: po.status.replace('_', ' ').toUpperCase(),
          };
          if (canViewFinancial) {
            base[`Total (${appConfig.currencySymbol})`] = Number(po.totalAmount.toFixed(2));
          }
          return base;
        }),
      };
    }

    if (activeTab === 'requests') {
      return {
        title: 'Stock Requests & Fulfillment Report',
        filePrefix: 'requests-report',
        summary: [`Requests: ${filteredRequests.length}`],
        objects: filteredRequests.map((r) => ({
          Date: formatDate(r.createdAt, dateFmt, tz),
          'Request No': r.requestNo,
          Department: r.departmentName,
          'Requested By': r.requestedByName,
          'Issued / Req':
            r.totalRequestedQty !== undefined
              ? `${r.totalIssuedQty ?? 0}/${r.totalRequestedQty}`
              : `${r.itemCount} line(s)`,
          Status: r.status.replace('_', ' ').toUpperCase(),
        })),
      };
    }

    return {
      title: 'Council Audit Log Report',
      filePrefix: 'audit-report',
      summary: [`Audit Entries: ${filteredAudit.length}`],
      objects: filteredAudit.map((l) => ({
        Timestamp: formatDateTime(l.createdAt, dateFmt, tz),
        User: l.actorName,
        Module: l.module,
        Action: l.action,
        Ref: l.referenceNo || l.targetLabel || '—',
        Details: l.details.slice(0, 120),
      })),
    };
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    const built = buildStructuredRowsForExport();
    exportRowsToFile(built.objects, built.title, built.filePrefix, format, appConfig.councilName);
    showToast(
      `Report Exported (${format.toUpperCase()})`,
      'success',
      `${built.objects.length} rows exported for ${rangeLabel}`
    );
  };

  const handleExportPdf = () => {
    const built = buildStructuredRowsForExport();
    const cols = built.objects.length > 0 ? Object.keys(built.objects[0]) : ['Notice'];
    const bodyRows =
      built.objects.length > 0
        ? built.objects.map((row) => cols.map((c) => row[c] ?? '—'))
        : [['No records match the selected filters.']];

    exportReportToPdf({
      title: built.title,
      subtitle: `Period: ${rangeLabel}`,
      councilName: appConfig.councilName,
      address: appConfig.address,
      contactLine: [appConfig.contactPhone, appConfig.contactEmail].filter(Boolean).join(' · '),
      preparedBy: userProfile?.fullName || 'Council Officer',
      filtersSummary: [
        movementTypeFilter !== 'all' ? `Type: ${movementTypeFilter}` : '',
        departmentFilter !== 'all' ? `Dept: ${departmentFilter}` : '',
        actorFilter !== 'all' ? `User: ${actorFilter}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      columns: cols,
      rows: bodyRows,
      summaryLines: built.summary,
      fileNamePrefix: built.filePrefix,
      dateFormat: dateFmt,
      timeZone: tz,
    });
    showToast('PDF Report Generated', 'success', `${built.title} downloaded.`);
  };

  return (
    <div className="space-y-6">
      {/* Print-Only Official Council Report Letterhead */}
      <div className="hidden print-only border-b-2 border-[#17294B] pb-4 mb-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <CouncilEmblem
              logoDataUrl={appConfig.logoDataUrl}
              councilName={appConfig.councilName}
              size="md"
            />
            <div>
              <h1 className="text-lg font-bold text-slate-900">{appConfig.councilName}</h1>
              {appConfig.address && <p className="text-xs text-slate-600">{appConfig.address}</p>}
              <p className="text-xs text-slate-600">
                Official Stock &amp; Inventory Report · Period: {rangeLabel}
              </p>
            </div>
          </div>
          <div className="text-right text-xs text-slate-600">
            <p>Prepared By: {userProfile?.fullName}</p>
            <p>Printed On: {formatDateTime(new Date(), dateFmt, tz)}</p>
          </div>
        </div>
      </div>

      {/* Controls & Date Range Picker */}
      <section className="no-print erp-card p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center dark:border-slate-800">
          <div>
            <h2 className="erp-section-title">Council Stock, Procurement &amp; Governance Reports</h2>
            <p className="erp-caption mt-1">
              Filter by date range, department, category, movement type, or officer and export to Excel, CSV, or official PDF.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
              Print
            </button>
            {canExport && (
              <>
                <button
                  type="button"
                  onClick={() => handleExport('xlsx')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
                  Export Excel
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#20385F]"
                >
                  <FileText className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Export PDF
                </button>
              </>
            )}
          </div>
        </div>

        {/* Date Range & Presets */}
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              From Date
            </label>
            <div className="relative mt-1.5">
              <Calendar
                className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400"
                strokeWidth={1.75}
              />
              <input
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              To Date
            </label>
            <div className="relative mt-1.5">
              <Calendar
                className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400"
                strokeWidth={1.75}
              />
              <input
                type="date"
                value={toDateFilter}
                onChange={(e) => {
                  setToDateFilter(e.target.value);
                  setPage(1);
                }}
                className="rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'today', label: 'Today' },
              { id: '7d', label: 'Last 7 Days' },
              { id: 'month', label: 'This Month' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'year', label: 'This Year' },
              { id: 'all', label: 'All Dates' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() =>
                  applyPreset(p.id as 'today' | '7d' | 'month' | '30d' | 'year' | 'all')
                }
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <div className="erp-card p-6">
          <p className="erp-caption font-medium">Selected Period</p>
          <p className="mt-2 font-mono text-sm font-semibold text-[#17294B] dark:text-teal-400">
            {rangeLabel}
          </p>
          <p className="erp-caption mt-1.5 tabular-nums">
            {rangeSummary.totalMovements} movement record{rangeSummary.totalMovements === 1 ? '' : 's'}
          </p>
        </div>

        <div className="erp-card border-t-2 border-t-emerald-500 p-6">
          <div className="flex items-center justify-between">
            <p className="erp-caption font-medium">Total Stock In</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
              <ArrowDownLeft className="h-4 w-4" strokeWidth={1.75} />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            +{rangeSummary.unitsIn.toLocaleString()}
          </p>
          <p className="erp-caption mt-1.5 tabular-nums">
            {canViewFinancial
              ? `Est. value: ${formatCurrency(rangeSummary.valueIn, appConfig.currencySymbol, appConfig.currencyPosition)}`
              : 'Units received in period'}
          </p>
        </div>

        <div className="erp-card border-t-2 border-t-red-500 p-6">
          <div className="flex items-center justify-between">
            <p className="erp-caption font-medium">Total Stock Out</p>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-400">
              <ArrowUpRight className="h-4 w-4" strokeWidth={1.75} />
            </span>
          </div>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-red-700 dark:text-red-400">
            -{rangeSummary.unitsOut.toLocaleString()}
          </p>
          <p className="erp-caption mt-1.5 tabular-nums">
            {canViewFinancial
              ? `Est. value: ${formatCurrency(rangeSummary.valueOut, appConfig.currencySymbol, appConfig.currencyPosition)}`
              : 'Units issued in period'}
          </p>
        </div>

        <div className="erp-card p-6">
          <p className="erp-caption font-medium">
            {canViewFinancial ? 'Current Stock Valuation' : 'Net Period Change'}
          </p>
          <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {canViewFinancial
              ? formatCurrency(
                  totalInventoryValuation,
                  appConfig.currencySymbol,
                  appConfig.currencyPosition
                )
              : `${rangeSummary.netChange >= 0 ? '+' : ''}${rangeSummary.netChange.toLocaleString()}`}
          </p>
          <p className="erp-caption mt-1.5 tabular-nums">
            {canViewFinancial
              ? `${stockStatusRows.length} active catalogue items`
              : 'Net unit change in range'}
          </p>
        </div>
      </div>

      {/* Report Tabs & Table */}
      <section className="erp-card overflow-hidden">
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-3 dark:border-slate-800">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'movements', label: 'Movements Ledger', icon: BarChart3 },
              { id: 'item_summary', label: 'Item In / Out Summary', icon: Layers },
              { id: 'department_usage', label: 'Department Usage', icon: Building2 },
              { id: 'stock_status', label: 'Valuation & Low Stock', icon: BarChart3 },
              ...(canViewProcurement
                ? [{ id: 'procurement', label: 'Procurement / POs', icon: FileSpreadsheet }]
                : []),
              { id: 'requests', label: 'Stock Requests', icon: ClipboardList },
              ...(canViewAudit ? [{ id: 'audit', label: 'Audit Report', icon: ShieldCheck }] : []),
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id as ReportTab);
                    setPage(1);
                  }}
                  className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold ${
                    active
                      ? 'bg-[#17294B] text-white'
                      : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {tab.label}
                </button>
              );
            })}
          </div>
          {activeTab === 'audit' ? (
            <HistoryWindowControls windowState={auditWindow} />
          ) : activeTab === 'procurement' ? (
            <HistoryWindowControls olderState={poWindow} />
          ) : activeTab === 'requests' ? (
            <HistoryWindowControls olderState={requestsWindow} />
          ) : activeTab !== 'stock_status' ? (
            <HistoryWindowControls windowState={movementsWindow} />
          ) : null}
        </div>

        <DataTableToolbar
          searchValue={searchTerm}
          onSearchChange={(val) => {
            setSearchTerm(val);
            setPage(1);
          }}
          searchPlaceholder="Search item, code, PO/request ref, or officer..."
          columns={activeTab === 'movements' ? movementColumns : undefined}
          onToggleColumn={activeTab === 'movements' ? handleToggleColumn : undefined}
          onExport={canExport ? handleExport : undefined}
          extraControls={
            <div className="flex flex-wrap items-center gap-2">
              {(activeTab === 'movements' ||
                activeTab === 'item_summary' ||
                activeTab === 'stock_status') && (
                <select
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by category"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">All Categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}

              {(activeTab === 'movements' ||
                activeTab === 'department_usage' ||
                activeTab === 'requests') && (
                <select
                  value={departmentFilter}
                  onChange={(e) => {
                    setDepartmentFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by department"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">All Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}

              {(activeTab === 'movements' || activeTab === 'audit') && (
                <select
                  value={actorFilter}
                  onChange={(e) => {
                    setActorFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by officer"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">All Officers</option>
                  {uniqueMovementActors.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
              )}

              {activeTab === 'stock_status' && (
                <>
                  <select
                    value={locationFilter}
                    onChange={(e) => {
                      setLocationFilter(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Filter by location"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="all">All Locations</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Filter by stock status"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="all">All Statuses</option>
                    <option value="in_stock">In Stock</option>
                    <option value="low_stock">Low Stock</option>
                    <option value="under_five">Less Than 5 in Stock</option>
                    <option value="out_of_stock">Out of Stock</option>
                    <option value="expiring">Expiring Soon</option>
                  </select>
                </>
              )}

              {activeTab === 'movements' && (
                <select
                  value={movementTypeFilter}
                  onChange={(e) => {
                    setMovementTypeFilter(e.target.value as 'all' | StockMovementType);
                    setPage(1);
                  }}
                  aria-label="Filter by movement type"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">All Movement Types</option>
                  <option value="stock_in">Stock In (Received)</option>
                  <option value="stock_out">Stock Out (Issued)</option>
                  <option value="adjustment">Adjustments</option>
                  <option value="transfer">Location Transfers</option>
                  <option value="initial">Opening Balances</option>
                </select>
              )}
            </div>
          }
        />

        <div className="max-h-[600px] overflow-auto">
          {activeTab === 'movements' &&
            (pagedMovements.length === 0 ? (
              <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No stock movements recorded for {rangeLabel}.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    {visibleColumns.date && <th className="px-4 py-3">Date</th>}
                    {visibleColumns.ref && <th className="px-4 py-3">Ref</th>}
                    {visibleColumns.type && <th className="px-4 py-3">Type</th>}
                    {visibleColumns.item && <th className="px-4 py-3">Item</th>}
                    {visibleColumns.prev && <th className="px-4 py-3 text-right">Prev</th>}
                    {visibleColumns.change && <th className="px-4 py-3 text-right">Change</th>}
                    {visibleColumns.newQty && <th className="px-4 py-3 text-right">New</th>}
                    {visibleColumns.party && <th className="px-4 py-3">Dept / Supplier</th>}
                    {visibleColumns.takenBy && <th className="px-4 py-3">Taken By</th>}
                    {visibleColumns.givenBy && <th className="px-4 py-3">Given / By</th>}
                    {visibleColumns.reason && <th className="px-4 py-3">Reason</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedMovements.map((m) => (
                    <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      {visibleColumns.date && (
                        <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatDate(m.effectiveDate || m.createdAt, dateFmt, tz)}
                        </td>
                      )}
                      {visibleColumns.ref && (
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-slate-600 dark:text-slate-300">
                          {m.referenceNo || '—'}
                        </td>
                      )}
                      {visibleColumns.type && (
                        <td className="whitespace-nowrap px-4 py-3">
                          <StatusPill
                            tone={
                              m.movementType === 'stock_in' || m.movementType === 'initial'
                                ? 'success'
                                : m.movementType === 'stock_out'
                                  ? 'danger'
                                  : m.movementType === 'transfer'
                                    ? 'teal'
                                    : 'warning'
                            }
                            label={m.movementType.replace('_', ' ').toUpperCase()}
                          />
                        </td>
                      )}
                      {visibleColumns.item && (
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onViewItem(m.itemId)}
                            className="text-left font-medium text-slate-900 hover:text-[#009C91] hover:underline dark:text-slate-100"
                          >
                            {m.itemName}
                          </button>
                          <span className="ml-1.5 font-mono text-[11px] text-slate-400">
                            ({m.itemCode})
                          </span>
                        </td>
                      )}
                      {visibleColumns.prev && (
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                          {m.previousQty}
                        </td>
                      )}
                      {visibleColumns.change && (
                        <td
                          className={`whitespace-nowrap px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                            m.movementType === 'transfer'
                              ? 'text-slate-500'
                              : m.quantityChange >= 0
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {m.movementType === 'transfer'
                            ? 'Transfer'
                            : `${m.quantityChange >= 0 ? '+' : ''}${m.quantityChange} ${m.unitName}`}
                        </td>
                      )}
                      {visibleColumns.newQty && (
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold tabular-nums">
                          {m.newQty}
                        </td>
                      )}
                      {visibleColumns.party && (
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {m.movementType === 'transfer'
                            ? `${m.fromLocationName || ''} → ${m.toLocationName || ''}`
                            : m.departmentName || m.supplierName || '—'}
                        </td>
                      )}
                      {visibleColumns.takenBy && (
                        <td className="whitespace-nowrap px-4 py-3 text-slate-700 dark:text-slate-200">
                          {m.recipientName || '—'}
                        </td>
                      )}
                      {visibleColumns.givenBy && (
                        <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-slate-300">
                          {m.performedByName}
                        </td>
                      )}
                      {visibleColumns.reason && (
                        <td className="max-w-xs truncate px-4 py-3 text-slate-600 dark:text-slate-300">
                          {m.reason}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}

          {activeTab === 'item_summary' &&
            (pagedItemSummary.length === 0 ? (
              <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No item activity recorded in {rangeLabel}.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Item Name</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3 text-right">Stock In</th>
                    <th className="px-4 py-3 text-right">Stock Out</th>
                    <th className="px-4 py-3 text-right">Adj.</th>
                    <th className="px-4 py-3 text-right">Net Change</th>
                    <th className="px-4 py-3 text-right">Current Stock</th>
                    {canViewFinancial && <th className="px-4 py-3 text-right">Current Value</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedItemSummary.map((row) => {
                    const net = row.inQty - row.outQty + row.adjQty;
                    const underFive = isLowStockUnderFive(row.currentQty);
                    const isZero = row.currentQty <= 0;
                    return (
                      <tr
                        key={row.itemId}
                        className={
                          isZero
                            ? 'bg-red-50/75 hover:bg-red-100/70 dark:bg-red-950/25 dark:hover:bg-red-950/40'
                            : underFive
                              ? 'bg-amber-50/80 hover:bg-amber-100/70 dark:bg-amber-950/20 dark:hover:bg-amber-950/35'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-3 font-mono font-semibold text-[#17294B] dark:text-teal-400">
                          {row.itemCode}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onViewItem(row.itemId)}
                            className="text-left font-medium hover:text-[#009C91] hover:underline"
                          >
                            {row.itemName}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {row.categoryName}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                          +{row.inQty}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-red-700 dark:text-red-400">
                          -{row.outQty}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                          {row.adjQty >= 0 ? `+${row.adjQty}` : row.adjQty}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                          {net >= 0 ? `+${net}` : net} {row.unitName}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono font-bold tabular-nums ${
                            isZero
                              ? 'text-red-700 dark:text-red-400'
                              : underFive
                                ? 'text-amber-800 dark:text-amber-300'
                                : ''
                          }`}
                        >
                          {row.currentQty} {row.unitName}
                        </td>
                        {canViewFinancial && (
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatCurrency(
                              row.currentQty * row.unitCost,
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
            ))}

          {activeTab === 'department_usage' &&
            (pagedDepartments.length === 0 ? (
              <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No departmental stock issues recorded in {rangeLabel}.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Department / Section</th>
                    <th className="px-4 py-3 text-right">Issue Transactions</th>
                    <th className="px-4 py-3 text-right">Total Units Issued</th>
                    {canViewFinancial && <th className="px-4 py-3 text-right">Estimated Value</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedDepartments.map((d) => (
                    <tr
                      key={d.departmentName}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3.5 font-semibold text-slate-900 dark:text-slate-100">
                        {d.departmentName}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono tabular-nums">
                        {d.issueCount}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-[#17294B] dark:text-teal-400">
                        {d.totalUnits} units
                      </td>
                      {canViewFinancial && (
                        <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums">
                          {formatCurrency(
                            d.totalValue,
                            appConfig.currencySymbol,
                            appConfig.currencyPosition
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}

          {activeTab === 'stock_status' &&
            (pagedStockStatus.length === 0 ? (
              <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No inventory items match the selected filters.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Code</th>
                    <th className="px-4 py-3">Item Name</th>
                    <th className="px-4 py-3">Category</th>
                    <th className="px-4 py-3">Location</th>
                    <th className="px-4 py-3 text-right">Qty</th>
                    <th className="px-4 py-3 text-right">Reorder</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Expiry</th>
                    {canViewFinancial && <th className="px-4 py-3 text-right">Total Value</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedStockStatus.map((it) => {
                    const st = getStockStatus(it.currentQty, it.reorderLevel);
                    const underFive = isLowStockUnderFive(it.currentQty, it.isArchived);
                    const isZero = it.currentQty <= 0;
                    return (
                      <tr
                        key={it.id}
                        className={
                          isZero
                            ? 'bg-red-50/75 hover:bg-red-100/70 dark:bg-red-950/25 dark:hover:bg-red-950/40'
                            : underFive
                              ? 'bg-amber-50/80 hover:bg-amber-100/70 dark:bg-amber-950/20 dark:hover:bg-amber-950/35'
                              : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-3 font-mono font-semibold text-[#17294B] dark:text-teal-400">
                          {it.itemCode}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onViewItem(it.id)}
                            className="text-left font-medium hover:text-[#009C91] hover:underline"
                          >
                            {it.name}
                          </button>
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {it.categoryName}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {it.locationName}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                          {it.currentQty} {it.unitName}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                          {it.reorderLevel}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={st} />
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-500">
                          {it.trackExpiry && it.expiryDate
                            ? formatDate(it.expiryDate, dateFmt, tz)
                            : '—'}
                        </td>
                        {canViewFinancial && (
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                            {formatCurrency(
                              (it.unitCost ?? 0) * it.currentQty,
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
            ))}

          {activeTab === 'procurement' &&
            (pagedPOs.length === 0 ? (
              <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No purchase orders found for {rangeLabel}.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">PO No.</th>
                    <th className="px-4 py-3">Order Date</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3 text-right">Received / Ordered</th>
                    <th className="px-4 py-3">Status</th>
                    {canViewFinancial && <th className="px-4 py-3 text-right">Total Value</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedPOs.map((po) => (
                    <tr key={po.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono font-semibold text-[#17294B] dark:text-teal-400">
                        {po.poNumber}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {formatDate(po.orderDate, dateFmt, tz)}
                      </td>
                      <td className="px-4 py-3">{po.supplierName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {po.totalReceivedQty} / {po.totalOrderedQty}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill
                          tone={
                            po.status === 'received'
                              ? 'success'
                              : po.status === 'cancelled'
                                ? 'neutral'
                                : 'warning'
                          }
                          label={po.status.replace('_', ' ').toUpperCase()}
                        />
                      </td>
                      {canViewFinancial && (
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                          {formatCurrency(
                            po.totalAmount,
                            appConfig.currencySymbol,
                            appConfig.currencyPosition
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}

          {activeTab === 'requests' &&
            (pagedRequests.length === 0 ? (
              <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No stock requests found for {rangeLabel}.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Request No</th>
                    <th className="px-4 py-3">Department</th>
                    <th className="px-4 py-3">Requested By</th>
                    <th className="px-4 py-3 text-right">Issued / Req</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedRequests.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-3 font-mono tabular-nums">
                        {formatDate(r.createdAt, dateFmt, tz)}
                      </td>
                      <td className="px-4 py-3 font-mono font-semibold text-[#17294B] dark:text-teal-400">
                        {r.requestNo}
                      </td>
                      <td className="px-4 py-3">{r.departmentName}</td>
                      <td className="px-4 py-3">{r.requestedByName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {r.totalRequestedQty !== undefined
                          ? `${r.totalIssuedQty ?? 0} / ${r.totalRequestedQty}`
                          : `${r.itemCount} line(s)`}
                      </td>
                      <td className="px-4 py-3">
                        <StatusPill
                          tone={
                            r.status === 'completed' || r.status === 'issued'
                              ? 'success'
                              : r.status === 'rejected'
                                ? 'danger'
                                : 'neutral'
                          }
                          label={r.status.replace('_', ' ').toUpperCase()}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}

          {activeTab === 'audit' &&
            (pagedAudit.length === 0 ? (
              <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
                No audit events recorded for {rangeLabel}.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Officer</th>
                    <th className="px-4 py-3">Module</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pagedAudit.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="whitespace-nowrap px-4 py-3 font-mono tabular-nums text-slate-500">
                        {formatDateTime(l.createdAt, dateFmt, tz)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium">{l.actorName}</td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <StatusPill tone="neutral" label={l.module} />
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] font-semibold text-[#17294B] dark:text-teal-400">
                        {l.action}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{l.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
        </div>

        <PaginationBar
          totalItems={activeTotalCount}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </section>
    </div>
  );
}
