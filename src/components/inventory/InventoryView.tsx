import React, { useMemo, useState } from 'react';
import {
  Plus,
  Upload,
  Eye,
  Edit3,
  Archive,
  RotateCcw,
  ArrowUpDown,
  PackageOpen,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import {
  daysUntil,
  exportInventoryData,
  formatCurrency,
  formatDate,
  getStockStatus,
  isLowStockUnderFive,
} from '@/src/utils/dateFormat';
import { StatusBadge } from '@/src/components/common/StatusBadge';
import { DataTableToolbar, type FilterChipOption, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { RowActionMenu } from '@/src/components/common/RowActionMenu';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import type { ItemWithCost, MasterLookup } from '@/src/types/inventory';

type SortField = 'itemCode' | 'name' | 'categoryName' | 'currentQty' | 'unitCost' | 'updatedAt';

interface InventoryViewProps {
  items: ItemWithCost[];
  categories: MasterLookup[];
  locations: MasterLookup[];
  loading: boolean;
  onViewItem: (itemId: string) => void;
  onAddItem: () => void;
  onEditItem: (item: ItemWithCost) => void;
  onToggleArchive: (item: ItemWithCost) => void;
  onOpenCsvImport: () => void;
}

export function InventoryView({
  items,
  categories,
  locations,
  loading,
  onViewItem,
  onAddItem,
  onEditItem,
  onToggleArchive,
  onOpenCsvImport,
}: InventoryViewProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const canViewCosts = hasPermission('inventory', 'viewCosts');
  const canCreate = hasPermission('inventory', 'create');
  const canEdit = hasPermission('inventory', 'edit');
  const canArchive = hasPermission('inventory', 'archive');
  const canExport = hasPermission('inventory', 'export');
  const canViewArchived =
    userProfile?.role === 'administrator' ||
    canViewCosts ||
    hasPermission('administration', 'viewAuditLogs');

  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [locationFilter, setLocationFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortField, setSortField] = useState<SortField>('itemCode');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [visibleCols, setVisibleCols] = useState<Record<string, boolean>>({
    category: true,
    unit: true,
    reorder: true,
    location: true,
    unitCost: true,
    status: true,
    updatedAt: true,
  });

  const toggleColumn = (key: string) => {
    setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const columnOptions: TableColumnOption[] = useMemo(
    () => [
      { key: 'category', label: 'Category', visible: visibleCols.category },
      { key: 'unit', label: 'Unit', visible: visibleCols.unit },
      { key: 'reorder', label: 'Reorder Level', visible: visibleCols.reorder },
      { key: 'location', label: 'Location', visible: visibleCols.location },
      ...(canViewCosts
        ? [{ key: 'unitCost', label: 'Unit Cost', visible: visibleCols.unitCost }]
        : []),
      { key: 'status', label: 'Status', visible: visibleCols.status },
      { key: 'updatedAt', label: 'Last Updated', visible: visibleCols.updatedAt },
    ],
    [visibleCols, canViewCosts]
  );

  const showArchived = statusFilter === 'archived';

  const statusCounts = useMemo(() => {
    const active = items.filter((i) => !i.isArchived);
    return {
      all: active.length,
      in_stock: active.filter((i) => getStockStatus(i.currentQty, i.reorderLevel) === 'in_stock').length,
      low_stock: active.filter((i) => getStockStatus(i.currentQty, i.reorderLevel) === 'low_stock').length,
      under_five: active.filter((i) => isLowStockUnderFive(i.currentQty, i.isArchived)).length,
      out_of_stock: active.filter((i) => getStockStatus(i.currentQty, i.reorderLevel) === 'out_of_stock').length,
      expiring: active.filter((i) => {
        const d = i.trackExpiry && i.expiryDate ? daysUntil(i.expiryDate) : null;
        return d !== null && d <= 30;
      }).length,
      archived: items.filter((i) => i.isArchived).length,
    };
  }, [items]);

  const filterChips: FilterChipOption[] = useMemo(
    () => [
      { id: 'all', label: 'All Active', count: statusCounts.all },
      { id: 'in_stock', label: 'In Stock', count: statusCounts.in_stock },
      { id: 'low_stock', label: 'Low Stock', count: statusCounts.low_stock },
      { id: 'under_five', label: '< 5 Units', count: statusCounts.under_five },
      { id: 'out_of_stock', label: 'Out of Stock', count: statusCounts.out_of_stock },
      { id: 'expiring', label: 'Expiring (30d)', count: statusCounts.expiring },
      ...(canViewArchived
        ? [{ id: 'archived', label: 'Archived', count: statusCounts.archived }]
        : []),
    ],
    [statusCounts, canViewArchived]
  );

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items
      .filter((item) => {
        if (showArchived) {
          if (!item.isArchived) return false;
        } else if (item.isArchived) {
          return false;
        }

        if (categoryFilter !== 'all' && item.categoryId !== categoryFilter) return false;
        if (locationFilter !== 'all' && item.locationId !== locationFilter) return false;

        if (statusFilter !== 'all' && statusFilter !== 'archived') {
          const st = getStockStatus(item.currentQty, item.reorderLevel);
          if (statusFilter === 'expiring') {
            const d = item.trackExpiry && item.expiryDate ? daysUntil(item.expiryDate) : null;
            if (d === null || d > 30) return false;
          } else if (statusFilter === 'under_five') {
            if (!isLowStockUnderFive(item.currentQty, item.isArchived)) return false;
          } else if (st !== statusFilter) {
            return false;
          }
        }

        if (q) {
          const match =
            item.itemCode.toLowerCase().includes(q) ||
            item.name.toLowerCase().includes(q) ||
            item.categoryName.toLowerCase().includes(q) ||
            item.locationName.toLowerCase().includes(q) ||
            (item.supplierName || '').toLowerCase().includes(q) ||
            (item.poNumber || '').toLowerCase().includes(q);
          if (!match) return false;
        }
        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'currentQty') {
          cmp = a.currentQty - b.currentQty;
        } else if (sortField === 'unitCost') {
          cmp = (a.unitCost ?? 0) - (b.unitCost ?? 0);
        } else if (sortField === 'updatedAt') {
          cmp = formatDate(a.updatedAt).localeCompare(formatDate(b.updatedAt));
        } else {
          cmp = String(a[sortField] || '').localeCompare(String(b[sortField] || ''));
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
  }, [
    items,
    searchTerm,
    categoryFilter,
    locationFilter,
    statusFilter,
    showArchived,
    sortField,
    sortDir,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filtered, safePage, pageSize]
  );

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            {showArchived ? 'Archived Inventory Catalogue' : 'Council Stock Catalogue'}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {filtered.length} item{filtered.length === 1 ? '' : 's'} shown
            {statusCounts.under_five > 0 && !showArchived
              ? ` · ${statusCounts.under_five} item${statusCounts.under_five === 1 ? '' : 's'} under 5 units highlighted`
              : ''}
            {!canViewCosts ? ' · Unit costs restricted for your role' : ''}
          </p>
        </div>

        {canCreate && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenCsvImport}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Upload className="h-3.5 w-3.5 text-slate-500" strokeWidth={1.75} />
              Import CSV
            </button>
            <button
              type="button"
              onClick={onAddItem}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#0F2A4A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163861]"
            >
              <Plus className="h-4 w-4" strokeWidth={1.75} />
              Add Item
            </button>
          </div>
        )}
      </div>

      {/* Catalogue Table Card */}
      <div className="erp-card overflow-hidden">
        <DataTableToolbar
          searchValue={searchTerm}
          onSearchChange={(val) => {
            setSearchTerm(val);
            setPage(1);
          }}
          searchPlaceholder="Search code, item name, PO no., or supplier..."
          filterChips={filterChips}
          activeFilter={statusFilter}
          onFilterChange={(id) => {
            setStatusFilter(id);
            setPage(1);
          }}
          columns={columnOptions}
          onToggleColumn={toggleColumn}
          onExport={
            canExport
              ? (fmt) =>
                  exportInventoryData(
                    filtered,
                    fmt,
                    canViewCosts,
                    appConfig.currencySymbol,
                    appConfig.councilName
                  )
              : undefined
          }
          extraControls={
            <>
              <select
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by category"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Categories</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={locationFilter}
                onChange={(e) => {
                  setLocationFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter by location"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-medium text-slate-700 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <option value="all">All Locations</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </>
          }
        />

        {loading ? (
          <div className="space-y-3 p-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-11 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800"
              />
            ))}
          </div>
        ) : paginated.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <PackageOpen className="h-10 w-10 text-slate-300 dark:text-slate-600" strokeWidth={1.5} />
            <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
              No inventory items match your criteria
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
              {items.length === 0
                ? 'Start by adding your first council stock item or importing a CSV catalogue.'
                : 'Try adjusting your search query, category, location, or status filter.'}
            </p>
            {canCreate && items.length === 0 && (
              <button
                type="button"
                onClick={onAddItem}
                className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0F2A4A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163861]"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                Add First Item
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-400">
                  <tr>
                    <SortTh label="Code" field="itemCode" active={sortField} onSort={toggleSort} />
                    <SortTh label="Item Name" field="name" active={sortField} onSort={toggleSort} />
                    {visibleCols.category && (
                      <SortTh label="Category" field="categoryName" active={sortField} onSort={toggleSort} />
                    )}
                    {visibleCols.unit && <th className="px-4 py-3 font-semibold">Unit</th>}
                    <SortTh label="Qty" field="currentQty" active={sortField} onSort={toggleSort} align="right" />
                    {visibleCols.reorder && (
                      <th className="px-4 py-3 text-right font-semibold">Reorder</th>
                    )}
                    {visibleCols.location && <th className="px-4 py-3 font-semibold">Location</th>}
                    {canViewCosts && visibleCols.unitCost && (
                      <SortTh label="Unit Cost" field="unitCost" active={sortField} onSort={toggleSort} align="right" />
                    )}
                    {visibleCols.status && <th className="px-4 py-3 font-semibold">Status</th>}
                    {visibleCols.updatedAt && (
                      <SortTh label="Updated" field="updatedAt" active={sortField} onSort={toggleSort} />
                    )}
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginated.map((item) => {
                    const st = item.isArchived
                      ? 'archived'
                      : getStockStatus(item.currentQty, item.reorderLevel);
                    const underFive = isLowStockUnderFive(item.currentQty, item.isArchived);
                    const isZero = !item.isArchived && item.currentQty <= 0;
                    const rowAccent = isZero
                      ? 'bg-red-50/50 hover:bg-red-50 dark:bg-red-950/20 dark:hover:bg-red-950/35'
                      : underFive
                        ? 'bg-amber-50/55 hover:bg-amber-50 dark:bg-amber-950/20 dark:hover:bg-amber-950/35'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40';

                    return (
                      <tr key={item.id} className={rowAccent}>
                        <td
                          className={`whitespace-nowrap px-4 py-3.5 font-mono font-semibold text-[#0F2A4A] dark:text-[#0F9D8A] ${
                            isZero
                              ? 'border-l-3 border-l-red-600'
                              : underFive
                                ? 'border-l-3 border-l-amber-500'
                                : ''
                          }`}
                        >
                          {item.itemCode}
                        </td>
                        <td className="px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => onViewItem(item.id)}
                            className="text-left font-medium text-slate-900 hover:text-[#0F9D8A] hover:underline dark:text-slate-100"
                          >
                            {item.name}
                          </button>
                          {item.poNumber && (
                            <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              PO: {item.poNumber}
                            </p>
                          )}
                        </td>
                        {visibleCols.category && (
                          <td className="whitespace-nowrap px-4 py-3.5 text-slate-600 dark:text-slate-300">
                            {item.categoryName}
                          </td>
                        )}
                        {visibleCols.unit && (
                          <td className="whitespace-nowrap px-4 py-3.5 text-slate-600 dark:text-slate-300">
                            {item.unitName}
                          </td>
                        )}
                        <td
                          className={`tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-mono font-semibold ${
                            isZero
                              ? 'text-red-700 dark:text-red-400'
                              : underFive
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          <span>{item.currentQty}</span>
                          {underFive && (
                            <span
                              className={`ml-1.5 inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-semibold ${
                                isZero
                                  ? 'border-red-200 bg-red-100 text-red-700 dark:border-red-900 dark:bg-red-950/70 dark:text-red-300'
                                  : 'border-amber-200 bg-amber-100 text-amber-800 dark:border-amber-900 dark:bg-amber-950/70 dark:text-amber-300'
                              }`}
                            >
                              &lt; 5
                            </span>
                          )}
                        </td>
                        {visibleCols.reorder && (
                          <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-mono text-slate-500 dark:text-slate-400">
                            {item.reorderLevel}
                          </td>
                        )}
                        {visibleCols.location && (
                          <td className="whitespace-nowrap px-4 py-3.5 text-slate-600 dark:text-slate-300">
                            {item.locationName}
                          </td>
                        )}
                        {canViewCosts && visibleCols.unitCost && (
                          <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-mono text-slate-800 dark:text-slate-200">
                            {formatCurrency(
                              item.unitCost ?? 0,
                              appConfig.currencySymbol,
                              appConfig.currencyPosition
                            )}
                          </td>
                        )}
                        {visibleCols.status && (
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <StatusBadge status={st} />
                          </td>
                        )}
                        {visibleCols.updatedAt && (
                          <td className="tabular-nums whitespace-nowrap px-4 py-3.5 font-mono text-slate-500 dark:text-slate-400">
                            {formatDate(item.updatedAt)}
                          </td>
                        )}
                        <td className="whitespace-nowrap px-4 py-3.5 text-right">
                          <RowActionMenu
                            ariaLabel={`Actions for ${item.name}`}
                            items={[
                              {
                                label: 'View Details & Label',
                                icon: <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />,
                                onClick: () => onViewItem(item.id),
                              },
                              {
                                label: 'Edit Item',
                                icon: <Edit3 className="h-3.5 w-3.5" strokeWidth={1.75} />,
                                onClick: () => onEditItem(item),
                                hidden: !canEdit,
                              },
                              {
                                label: item.isArchived ? 'Restore Item' : 'Archive Item',
                                icon: item.isArchived ? (
                                  <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                                ) : (
                                  <Archive className="h-3.5 w-3.5" strokeWidth={1.75} />
                                ),
                                onClick: () => onToggleArchive(item),
                                hidden: !canArchive,
                                tone: item.isArchived ? 'accent' : 'danger',
                              },
                            ]}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <PaginationBar
              totalItems={filtered.length}
              page={safePage}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </>
        )}
      </div>
    </div>
  );
}

function SortTh({
  label,
  field,
  active,
  onSort,
  align = 'left',
}: {
  label: string;
  field: SortField;
  active: SortField;
  onSort: (f: SortField) => void;
  align?: 'left' | 'right';
}) {
  return (
    <th className={`px-4 py-3 font-semibold ${align === 'right' ? 'text-right' : 'text-left'}`}>
      <button
        type="button"
        onClick={() => onSort(field)}
        className={`inline-flex items-center gap-1 uppercase hover:text-slate-900 dark:hover:text-white ${
          active === field ? 'text-[#0F2A4A] dark:text-[#0F9D8A]' : ''
        }`}
      >
        {label}
        <ArrowUpDown className="h-3 w-3 opacity-60" strokeWidth={1.75} />
      </button>
    </th>
  );
}
