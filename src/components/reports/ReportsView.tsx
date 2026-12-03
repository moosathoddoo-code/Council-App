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
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import {
  daysUntil,
  exportRowsToFile,
  formatCurrency,
  formatDate,
  getStockStatus,
  getStockStatusLabel,
  isDateWithinRange,
  isLowStockUnderFive,
  toIsoDateLocal,
} from '@/src/utils/dateFormat';
import { CouncilEmblem } from '@/src/components/common/CouncilEmblem';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { StatusBadge, StatusPill } from '@/src/components/common/StatusBadge';
import type {
  ItemWithCost,
  MasterLookup,
  StockMovement,
  StockMovementType,
} from '@/src/types/inventory';

type ReportTab = 'movements' | 'item_summary' | 'department_usage' | 'stock_status';

interface ReportsViewProps {
  items: ItemWithCost[];
  movements: StockMovement[];
  categories: MasterLookup[];
  departments: MasterLookup[];
  locations: MasterLookup[];
  onViewItem: (itemId: string) => void;
}

export function ReportsView({
  items,
  movements,
  categories,
  departments,
  locations,
  onViewItem,
}: ReportsViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { showToast } = useToast();

  const canExport = hasPermission('reports', 'export');
  const canViewFinancial =
    hasPermission('reports', 'viewFinancial') || hasPermission('inventory', 'viewCosts');

  const [activeTab, setActiveTab] = useState<ReportTab>('movements');
  const [fromDate, setFromDate] = useState(() => {
    const now = new Date();
    return toIsoDateLocal(new Date(now.getFullYear(), now.getMonth(), 1));
  });
  const [toDateFilter, setToDateFilter] = useState(() => toIsoDateLocal());
  const [movementTypeFilter, setMovementTypeFilter] = useState<'all' | StockMovementType>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [departmentFilter, setDepartmentFilter] = useState('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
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

  const applyPreset = (preset: 'today' | '7d' | 'month' | '30d' | 'year' | 'all') => {
    const today = new Date();
    const todayIso = toIsoDateLocal(today);
    if (preset === 'today') {
      setFromDate(todayIso);
      setToDateFilter(todayIso);
    } else if (preset === '7d') {
      const start = new Date(today);
      start.setDate(start.getDate() - 6);
      setFromDate(toIsoDateLocal(start));
      setToDateFilter(todayIso);
    } else if (preset === 'month') {
      setFromDate(toIsoDateLocal(new Date(today.getFullYear(), today.getMonth(), 1)));
      setToDateFilter(todayIso);
    } else if (preset === '30d') {
      const start = new Date(today);
      start.setDate(start.getDate() - 29);
      setFromDate(toIsoDateLocal(start));
      setToDateFilter(todayIso);
    } else if (preset === 'year') {
      setFromDate(`${today.getFullYear()}-01-01`);
      setToDateFilter(todayIso);
    } else {
      setFromDate('');
      setToDateFilter('');
    }
    setPage(1);
  };

  const rangeLabel = useMemo(() => {
    if (fromDate && toDateFilter) return `${formatDate(fromDate)} to ${formatDate(toDateFilter)}`;
    if (fromDate) return `From ${formatDate(fromDate)}`;
    if (toDateFilter) return `Up to ${formatDate(toDateFilter)}`;
    return 'All Recorded Dates';
  }, [fromDate, toDateFilter]);

  const filteredMovements = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return movements.filter((m) => {
      if (fromDate || toDateFilter) {
        if (!isDateWithinRange(m.effectiveDate || m.createdAt, fromDate, toDateFilter)) {
          return false;
        }
      }
      if (movementTypeFilter !== 'all' && m.movementType !== movementTypeFilter) return false;
      if (departmentFilter !== 'all' && m.departmentName !== departmentFilter) return false;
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
    categoryFilter,
    locationFilter,
    searchTerm,
    itemMap,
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
      } else {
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
          const d = it.trackExpiry && it.expiryDate ? daysUntil(it.expiryDate) : null;
          if (d === null || d > 30) return false;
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
  }, [items, categoryFilter, locationFilter, statusFilter, searchTerm]);

  const totalInventoryValuation = useMemo(
    () =>
      stockStatusRows.reduce((sum, it) => sum + (it.unitCost ?? 0) * it.currentQty, 0),
    [stockStatusRows]
  );

  const activeTotalCount =
    activeTab === 'movements'
      ? filteredMovements.length
      : activeTab === 'item_summary'
        ? itemSummaryRows.length
        : activeTab === 'department_usage'
          ? departmentRows.length
          : stockStatusRows.length;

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

  const movementColumns: TableColumnOption[] = [
    { key: 'date', label: 'Date', visible: visibleColumns.date },
    { key: 'ref', label: 'Reference', visible: visibleColumns.ref },
    { key: 'type', label: 'Type', visible: visibleColumns.type },
    { key: 'item', label: 'Item', visible: visibleColumns.item },
    { key: 'prev', label: 'Previous Qty', visible: visibleColumns.prev },
    { key: 'change', label: 'Change', visible: visibleColumns.change },
    { key: 'newQty', label: 'New Qty', visible: visibleColumns.newQty },
    { key: 'party', label: 'Dept / Supplier', visible: visibleColumns.party },
    { key: 'takenBy', label: 'Taken By', visible: visibleColumns.takenBy },
    { key: 'givenBy', label: 'Given / By', visible: visibleColumns.givenBy },
    { key: 'reason', label: 'Reason', visible: visibleColumns.reason },
  ];

  const handleToggleColumn = (key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    if (activeTab === 'movements') {
      const rows = filteredMovements.map((m) => ({
        Date: formatDate(m.effectiveDate || m.createdAt),
        'Reference No': m.referenceNo || '—',
        Type: m.movementType.replace('_', ' ').toUpperCase(),
        'Item Code': m.itemCode,
        'Item Name': m.itemName,
        'Previous Qty': m.previousQty,
        Change: m.quantityChange,
        'New Qty': m.newQty,
        Unit: m.unitName,
        'Department / Supplier': m.departmentName || m.supplierName || '—',
        'Taken By': m.recipientName || '—',
        'Given / Entered By': m.performedByName,
        'PO Status':
          m.movementType === 'stock_in'
            ? m.poStatus === 'uploaded' || m.poFileDataUrl
              ? 'Uploaded'
              : 'Pending'
            : '—',
        Reason: m.reason,
      }));
      exportRowsToFile(rows, 'Movements Report', 'movements-report', format, appConfig.councilName);
    } else if (activeTab === 'item_summary') {
      const rows = itemSummaryRows.map((r) => {
        const base: Record<string, string | number> = {
          'Item Code': r.itemCode,
          'Item Name': r.itemName,
          Category: r.categoryName,
          Unit: r.unitName,
          'Stock In': r.inQty,
          'Stock Out': r.outQty,
          Adjustments: r.adjQty,
          'Net Change': r.inQty - r.outQty + r.adjQty,
          'Current On Hand': r.currentQty,
        };
        if (canViewFinancial) {
          base[`On-Hand Value (${appConfig.currencySymbol})`] = Number(
            (r.currentQty * r.unitCost).toFixed(2)
          );
        }
        return base;
      });
      exportRowsToFile(rows, 'Item Summary', 'item-summary-report', format, appConfig.councilName);
    } else if (activeTab === 'department_usage') {
      const rows = departmentRows.map((d) => {
        const base: Record<string, string | number> = {
          Department: d.departmentName,
          'Issue Transactions': d.issueCount,
          'Total Units Issued': d.totalUnits,
        };
        if (canViewFinancial) {
          base[`Estimated Value (${appConfig.currencySymbol})`] = Number(d.totalValue.toFixed(2));
        }
        return base;
      });
      exportRowsToFile(
        rows,
        'Department Usage',
        'department-usage-report',
        format,
        appConfig.councilName
      );
    } else {
      const rows = stockStatusRows.map((it) => {
        const st = getStockStatusLabel(getStockStatus(it.currentQty, it.reorderLevel));
        const base: Record<string, string | number> = {
          'Item Code': it.itemCode,
          'Item Name': it.name,
          Category: it.categoryName,
          Location: it.locationName,
          Unit: it.unitName,
          'Current Qty': it.currentQty,
          'Reorder Level': it.reorderLevel,
          Status: st,
          'Expiry Date': it.trackExpiry && it.expiryDate ? formatDate(it.expiryDate) : 'N/A',
        };
        if (canViewFinancial) {
          const uc = it.unitCost ?? 0;
          base[`Unit Cost (${appConfig.currencySymbol})`] = Number(uc.toFixed(2));
          base[`Total Value (${appConfig.currencySymbol})`] = Number((uc * it.currentQty).toFixed(2));
        }
        return base;
      });
      exportRowsToFile(rows, 'Stock Status', 'stock-status-report', format, appConfig.councilName);
    }

    showToast(
      `Report Exported (${format.toUpperCase()})`,
      'success',
      `Date range: ${rangeLabel}`
    );
  };

  return (
    <div className="space-y-6">
      {/* Print-Only Official Council Report Letterhead */}
      <div className="hidden print-only border-b-2 border-[#0F2A4A] pb-4 mb-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <CouncilEmblem
              logoDataUrl={appConfig.logoDataUrl}
              councilName={appConfig.councilName}
              size="md"
            />
            <div>
              <h1 className="text-lg font-bold text-slate-900">{appConfig.councilName}</h1>
              <p className="text-xs text-slate-600">
                Official Stock &amp; Inventory Report · Period: {rangeLabel}
              </p>
            </div>
          </div>
          <div className="text-right text-xs text-slate-600">
            <p>Prepared By: {userProfile?.fullName}</p>
            <p>Printed On: {formatDate(new Date())}</p>
          </div>
        </div>
      </div>

      {/* Controls & Date Range Picker */}
      <section className="no-print erp-card p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center dark:border-slate-800">
          <div>
            <h2 className="erp-section-title">Council Stock &amp; Inventory Reports</h2>
            <p className="erp-caption mt-1">
              Select any date range and filters to inspect movements, item totals, or departmental usage.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
              Print Report
            </button>
            {canExport && (
              <button
                type="button"
                onClick={() => handleExport('xlsx')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A4A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163861]"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                Export Excel
              </button>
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
                className="rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
                className="rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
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
          <p className="mt-2 font-mono text-sm font-semibold text-[#0F2A4A] dark:text-teal-400">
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
        <div className="no-print flex flex-wrap gap-1.5 border-b border-slate-200 px-6 py-3 dark:border-slate-800">
          {[
            { id: 'movements', label: 'Movements by Date', icon: BarChart3 },
            { id: 'item_summary', label: 'Item In / Out Summary', icon: Layers },
            { id: 'department_usage', label: 'Department Usage', icon: Building2 },
            { id: 'stock_status', label: 'Stock Status & Valuation', icon: BarChart3 },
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
                    ? 'bg-[#0F2A4A] text-white'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
                {tab.label}
              </button>
            );
          })}
        </div>

        <DataTableToolbar
          searchValue={searchTerm}
          onSearchChange={(val) => {
            setSearchTerm(val);
            setPage(1);
          }}
          searchPlaceholder="Search item, code, reference, or person..."
          columns={activeTab === 'movements' ? movementColumns : undefined}
          onToggleColumn={activeTab === 'movements' ? handleToggleColumn : undefined}
          onExport={canExport ? handleExport : undefined}
          extraControls={
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by category"
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              {activeTab !== 'stock_status' && (
                <select
                  value={departmentFilter}
                  onChange={(e) => {
                    setDepartmentFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter by department"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">All Departments</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}

              {activeTab === 'stock_status' ? (
                <>
                  <select
                    value={locationFilter}
                    onChange={(e) => {
                      setLocationFilter(e.target.value);
                      setPage(1);
                    }}
                    aria-label="Filter by location"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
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
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    <option value="all">All Statuses</option>
                    <option value="in_stock">In Stock</option>
                    <option value="low_stock">Low Stock</option>
                    <option value="under_five">Less Than 5 in Stock</option>
                    <option value="out_of_stock">Out of Stock</option>
                    <option value="expiring">Expiring Within 30 Days</option>
                  </select>
                </>
              ) : (
                <select
                  value={movementTypeFilter}
                  onChange={(e) => {
                    setMovementTypeFilter(e.target.value as 'all' | StockMovementType);
                    setPage(1);
                  }}
                  aria-label="Filter by movement type"
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">All Movement Types</option>
                  <option value="stock_in">Stock In (Received)</option>
                  <option value="stock_out">Stock Out (Issued)</option>
                  <option value="adjustment">Adjustments</option>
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
                          {formatDate(m.effectiveDate || m.createdAt)}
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
                            className="text-left font-medium text-slate-900 hover:text-[#0F9D8A] hover:underline dark:text-slate-100"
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
                            m.quantityChange >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }`}
                        >
                          {m.quantityChange >= 0 ? '+' : ''}
                          {m.quantityChange} {m.unitName}
                        </td>
                      )}
                      {visibleColumns.newQty && (
                        <td className="whitespace-nowrap px-4 py-3 text-right font-mono font-semibold tabular-nums">
                          {m.newQty}
                        </td>
                      )}
                      {visibleColumns.party && (
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {m.departmentName || m.supplierName || '—'}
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
                        <td className="px-4 py-3 font-mono font-semibold text-[#0F2A4A] dark:text-teal-400">
                          {row.itemCode}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onViewItem(row.itemId)}
                            className="text-left font-medium hover:text-[#0F9D8A] hover:underline"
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
                          {underFive && (
                            <span
                              className={`ml-1.5 inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${
                                isZero
                                  ? 'border-red-300 bg-red-100 text-red-800 dark:border-red-800 dark:bg-red-950/80 dark:text-red-300'
                                  : 'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                              }`}
                            >
                              &lt; 5
                            </span>
                          )}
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
                      <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-[#0F2A4A] dark:text-teal-400">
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
                        <td
                          className={`px-4 py-3 font-mono font-semibold text-[#0F2A4A] dark:text-teal-400 ${
                            isZero
                              ? 'border-l-4 border-l-red-600'
                              : underFive
                                ? 'border-l-4 border-l-amber-500'
                                : ''
                          }`}
                        >
                          {it.itemCode}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => onViewItem(it.id)}
                            className="text-left font-medium hover:text-[#0F9D8A] hover:underline"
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
                        <td
                          className={`px-4 py-3 text-right font-mono font-semibold tabular-nums ${
                            isZero
                              ? 'text-red-700 dark:text-red-400'
                              : underFive
                                ? 'text-amber-800 dark:text-amber-300'
                                : ''
                          }`}
                        >
                          {it.currentQty} {it.unitName}
                          {underFive && (
                            <span
                              className={`ml-1.5 inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${
                                isZero
                                  ? 'border-red-300 bg-red-100 text-red-800 dark:border-red-800 dark:bg-red-950/80 dark:text-red-300'
                                  : 'border-amber-300 bg-amber-100 text-amber-900 dark:border-amber-800 dark:bg-amber-950/80 dark:text-amber-300'
                              }`}
                            >
                              &lt; 5
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                          {it.reorderLevel}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={st} />
                        </td>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-500">
                          {it.trackExpiry && it.expiryDate ? formatDate(it.expiryDate) : '—'}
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
