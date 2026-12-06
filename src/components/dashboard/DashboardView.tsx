import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Package,
  DollarSign,
  AlertTriangle,
  XCircle,
  ClipboardList,
  CalendarClock,
  Plus,
  PackagePlus,
  PackageMinus,
  ArrowUpRight,
  ChevronDown,
  X,
  Info,
  Sparkles,
  FileSpreadsheet,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import {
  daysUntil,
  formatCurrency,
  formatDate,
  getStockStatus,
  isLowStockUnderFive,
  toDate,
} from '@/src/utils/dateFormat';
import { StatusBadge, StatusPill } from '@/src/components/common/StatusBadge';
import type {
  AppRoute,
  ItemWithCost,
  PurchaseOrder,
  StockMovement,
  StockRequest,
} from '@/src/types/inventory';

interface DashboardViewProps {
  items: ItemWithCost[];
  movements: StockMovement[];
  requests: StockRequest[];
  purchaseOrders?: PurchaseOrder[];
  loading: boolean;
  onNavigate: (route: AppRoute, itemId?: string) => void;
  onOpenNewItem: () => void;
}

function getGreeting(timeZone = 'Indian/Maldives'): string {
  try {
    const hourStr = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      hour12: false,
    }).format(new Date());
    const hour = Number(hourStr);
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  } catch {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }
}

export function DashboardView({
  items,
  movements,
  requests,
  purchaseOrders = [],
  loading,
  onNavigate,
  onOpenNewItem,
}: DashboardViewProps) {
  const { userProfile, roleDefinition, appConfig, hasPermission } = useAuth();
  const canViewCosts = hasPermission('inventory', 'viewCosts');
  const canViewProcurement = hasPermission('suppliers', 'view');
  const isAdmin = userProfile?.role === 'administrator';

  const dateFmt = appConfig.dateFormat ?? 'DD MMM YYYY';
  const tz = appConfig.timeZone ?? 'Indian/Maldives';

  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [moreActionsOpen, setMoreActionsOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreActionsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const activeItems = useMemo(() => items.filter((i) => !i.isArchived), [items]);

  const kpis = useMemo(() => {
    let totalValue = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let expiringSoonCount = 0;
    let newItemsThisWeek = 0;

    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const alertWindow = appConfig.lowStockAlertDays || 30;

    for (const item of activeItems) {
      if (canViewCosts) {
        totalValue += (item.unitCost ?? 0) * item.currentQty;
      }
      const status = getStockStatus(item.currentQty, item.reorderLevel);
      if (status === 'out_of_stock') outOfStockCount += 1;
      else if (status === 'low_stock' || isLowStockUnderFive(item.currentQty, item.isArchived)) {
        lowStockCount += 1;
      }

      if (item.trackExpiry && item.expiryDate) {
        const d = daysUntil(item.expiryDate, tz);
        if (d !== null && d <= alertWindow) {
          expiringSoonCount += 1;
        }
      }

      const created = toDate(item.createdAt);
      if (created && created.getTime() >= sevenDaysAgo) {
        newItemsThisWeek += 1;
      }
    }

    const recentMovementsWeek = movements.filter((m) => {
      const d = toDate(m.effectiveDate || m.createdAt);
      return d ? d.getTime() >= sevenDaysAgo : false;
    }).length;

    const pendingRequests = requests.filter(
      (r) =>
        r.status !== 'completed' &&
        r.status !== 'rejected' &&
        r.status !== 'cancelled' &&
        r.status !== 'draft' &&
        (hasPermission('requests', 'viewAll') || r.requestedByUid === userProfile?.uid)
    ).length;

    return {
      totalItems: activeItems.length,
      newItemsThisWeek,
      recentMovementsWeek,
      totalValue,
      lowStockCount,
      outOfStockCount,
      pendingRequests,
      expiringSoonCount,
    };
  }, [
    activeItems,
    movements,
    canViewCosts,
    requests,
    hasPermission,
    userProfile?.uid,
    appConfig.lowStockAlertDays,
    tz,
  ]);

  const quickActions = useMemo(() => {
    const list: {
      id: string;
      label: string;
      icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
      onClick: () => void;
    }[] = [];

    if (hasPermission('inventory', 'create')) {
      list.push({
        id: 'add-item',
        label: 'Add Item',
        icon: Plus,
        onClick: onOpenNewItem,
      });
    }
    if (hasPermission('stockIn', 'create')) {
      list.push({
        id: 'stock-in',
        label: 'Receive Stock',
        icon: PackagePlus,
        onClick: () => onNavigate('stock-in'),
      });
    }
    if (hasPermission('stockOut', 'create')) {
      list.push({
        id: 'stock-out',
        label: 'Issue Stock',
        icon: PackageMinus,
        onClick: () => onNavigate('stock-out'),
      });
    }
    if (hasPermission('requests', 'create')) {
      list.push({
        id: 'requests',
        label: 'New Request',
        icon: ClipboardList,
        onClick: () => onNavigate('requests'),
      });
    }
    if (hasPermission('suppliers', 'view')) {
      list.push({
        id: 'suppliers',
        label: 'Purchase Orders',
        icon: FileSpreadsheet,
        onClick: () => onNavigate('suppliers'),
      });
    }
    if (hasPermission('reports', 'view')) {
      list.push({
        id: 'reports',
        label: 'View Reports',
        icon: ArrowUpRight,
        onClick: () => onNavigate('reports'),
      });
    }
    list.push({
      id: 'catalogue',
      label: 'Browse Catalogue',
      icon: Package,
      onClick: () => onNavigate('inventory'),
    });

    return list;
  }, [hasPermission, onNavigate, onOpenNewItem]);

  const primaryActions = quickActions.slice(0, 3);
  const overflowActions = quickActions.slice(3);

  const monthlySeries = useMemo(() => {
    const now = new Date();
    const months: { key: string; label: string; inQty: number; outQty: number }[] = [];
    const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      months.push({
        key,
        label: `${monthNames[d.getMonth()]} ${String(d.getFullYear()).slice(2)}`,
        inQty: 0,
        outQty: 0,
      });
    }

    const map = new Map(months.map((m) => [m.key, m]));
    for (const mov of movements) {
      const d = toDate(mov.effectiveDate || mov.createdAt);
      if (!d) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const bucket = map.get(key);
      if (!bucket) continue;
      if (mov.movementType === 'stock_in' || (mov.movementType === 'initial' && mov.quantityChange > 0)) {
        bucket.inQty += Math.abs(mov.quantityChange);
      } else if (mov.movementType === 'stock_out' || mov.quantityChange < 0) {
        bucket.outQty += Math.abs(mov.quantityChange);
      }
    }
    return months;
  }, [movements]);

  const hasMonthlyActivity = useMemo(
    () => monthlySeries.some((m) => m.inQty > 0 || m.outQty > 0),
    [monthlySeries]
  );

  const maxMonthlyVal = useMemo(
    () => Math.max(10, ...monthlySeries.flatMap((m) => [m.inQty, m.outQty])),
    [monthlySeries]
  );

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { name: string; count: number; totalUnits: number; totalValue: number }>();
    for (const item of activeItems) {
      const cur = map.get(item.categoryName) ?? {
        name: item.categoryName,
        count: 0,
        totalUnits: 0,
        totalValue: 0,
      };
      cur.count += 1;
      cur.totalUnits += item.currentQty;
      if (canViewCosts) {
        cur.totalValue += (item.unitCost ?? 0) * item.currentQty;
      }
      map.set(item.categoryName, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [activeItems, canViewCosts]);

  const topUsedItems = useMemo(() => {
    const map = new Map<string, { itemId: string; name: string; code: string; usedQty: number; unit: string }>();
    for (const mov of movements) {
      if (mov.movementType !== 'stock_out' && mov.quantityChange >= 0) continue;
      const qty = Math.abs(mov.quantityChange);
      const cur = map.get(mov.itemId) ?? {
        itemId: mov.itemId,
        name: mov.itemName,
        code: mov.itemCode,
        usedQty: 0,
        unit: mov.unitName,
      };
      cur.usedQty += qty;
      map.set(mov.itemId, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.usedQty - a.usedQty)
      .slice(0, 10);
  }, [movements]);

  const departmentUsage = useMemo(() => {
    const map = new Map<string, { name: string; usedQty: number }>();
    for (const mov of movements) {
      if (mov.movementType !== 'stock_out' && mov.quantityChange >= 0) continue;
      const dept = mov.departmentName || 'General Store';
      const cur = map.get(dept) ?? { name: dept, usedQty: 0 };
      cur.usedQty += Math.abs(mov.quantityChange);
      map.set(dept, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.usedQty - a.usedQty);
  }, [movements]);

  const attentionItems = useMemo(() => {
    const list: { item: ItemWithCost; reason: string; severity: 'critical' | 'warning' }[] = [];
    const alertWindow = appConfig.lowStockAlertDays || 30;
    for (const item of activeItems) {
      const status = getStockStatus(item.currentQty, item.reorderLevel);
      if (status === 'out_of_stock') {
        list.push({ item, reason: 'Out of stock (0 remaining)', severity: 'critical' });
        continue;
      }
      if (item.trackExpiry && item.expiryDate) {
        const d = daysUntil(item.expiryDate, tz);
        if (d !== null && d <= 0) {
          list.push({
            item,
            reason: `Expired on ${formatDate(item.expiryDate, dateFmt, tz)}`,
            severity: 'critical',
          });
          continue;
        }
        if (d !== null && d <= alertWindow) {
          list.push({
            item,
            reason: `Expires in ${d} day${d === 1 ? '' : 's'}`,
            severity: 'warning',
          });
          continue;
        }
      }
      if (status === 'low_stock' || isLowStockUnderFive(item.currentQty, item.isArchived)) {
        const underFive = isLowStockUnderFive(item.currentQty, item.isArchived);
        list.push({
          item,
          reason:
            underFive && status !== 'low_stock'
              ? 'Low stock (< 5 threshold)'
              : `Below reorder (${item.reorderLevel} ${item.unitName})`,
          severity: 'warning',
        });
      }
    }
    return list.slice(0, 8);
  }, [activeItems, appConfig.lowStockAlertDays, dateFmt, tz]);

  const recentMovements = useMemo(() => movements.slice(0, 8), [movements]);
  const recentPurchaseOrders = useMemo(
    () =>
      [...purchaseOrders]
        .sort((a, b) => b.orderDate.localeCompare(a.orderDate))
        .slice(0, 5),
    [purchaseOrders]
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-20 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        <div className="grid grid-cols-2 gap-6 md:grid-cols-3 xl:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
          <div className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {isAdmin && activeItems.length === 0 && !noticeDismissed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-2.5 text-xs text-slate-800 dark:border-teal-900/60 dark:bg-teal-950/35 dark:text-slate-200">
          <div className="flex items-center gap-2.5">
            <Info className="h-4 w-4 shrink-0 text-[#0F9D8A]" strokeWidth={1.75} />
            <span>
              <strong className="font-semibold">Initial setup:</strong> No inventory items registered yet. Add your first item or pre-load sample data in Settings.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('admin-settings')}
              className="rounded-lg border border-teal-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#0F2A4A] hover:bg-teal-50 dark:border-teal-800 dark:bg-slate-900 dark:text-teal-300"
            >
              Open Settings
            </button>
            <button
              type="button"
              onClick={onOpenNewItem}
              className="rounded-lg bg-[#0F2A4A] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#163861]"
            >
              Add First Item
            </button>
            <button
              type="button"
              onClick={() => setNoticeDismissed(true)}
              aria-label="Dismiss notice"
              className="rounded-lg p-1 text-slate-400 hover:bg-white/70 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      {/* Simplified Welcome Header */}
      <div className="erp-card p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100 sm:text-2xl">
              {getGreeting(tz)}, {userProfile?.fullName || 'Council Officer'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {roleDefinition?.name || userProfile?.role} · {userProfile?.departmentName || 'Council Office'}
            </p>
          </div>

          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center lg:flex-col lg:items-end xl:flex-row xl:items-center">
            <span className="tabular-nums text-xs font-medium text-slate-500 dark:text-slate-400">
              {formatDate(new Date(), dateFmt, tz)}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              {primaryActions.map((act, index) => {
                const Icon = act.icon;
                const isPrimary = index === 0;
                return (
                  <button
                    key={act.id}
                    type="button"
                    onClick={act.onClick}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold ${
                      isPrimary
                        ? 'bg-[#0F2A4A] text-white hover:bg-[#163861]'
                        : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Icon
                      className={`h-3.5 w-3.5 ${isPrimary ? 'text-white' : 'text-[#0F9D8A]'}`}
                      strokeWidth={1.75}
                    />
                    {act.label}
                  </button>
                );
              })}

              {overflowActions.length > 0 && (
                <div ref={moreRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setMoreActionsOpen((o) => !o)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                  >
                    More actions
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
                  </button>
                  {moreActionsOpen && (
                    <div className="absolute right-0 z-30 mt-1.5 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                      {overflowActions.map((act) => {
                        const Icon = act.icon;
                        return (
                          <button
                            key={act.id}
                            type="button"
                            onClick={() => {
                              setMoreActionsOpen(false);
                              act.onClick();
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                          >
                            <Icon className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
                            {act.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div
        className={`grid grid-cols-2 gap-6 md:grid-cols-3 ${
          canViewCosts ? 'xl:grid-cols-6' : 'xl:grid-cols-5'
        }`}
      >
        <KpiCard
          label="Active Items"
          value={String(kpis.totalItems)}
          trend={`+${kpis.newItemsThisWeek} this week`}
          icon={Package}
          tone="neutral"
          onClick={() => onNavigate('inventory')}
        />
        {canViewCosts && (
          <KpiCard
            label="Stock Valuation"
            value={formatCurrency(
              kpis.totalValue,
              appConfig.currencySymbol,
              appConfig.currencyPosition
            )}
            trend={`${kpis.recentMovementsWeek} movements / 7d`}
            icon={DollarSign}
            tone="teal"
            onClick={() => onNavigate('inventory')}
          />
        )}
        <KpiCard
          label="Low Stock"
          value={String(kpis.lowStockCount)}
          trend={kpis.lowStockCount > 0 ? 'Reorder or < 5 left' : 'Healthy thresholds'}
          icon={AlertTriangle}
          tone={kpis.lowStockCount > 0 ? 'amber' : 'neutral'}
          onClick={() => onNavigate('inventory')}
        />
        <KpiCard
          label="Out of Stock"
          value={String(kpis.outOfStockCount)}
          trend={kpis.outOfStockCount > 0 ? 'Requires restocking' : 'Zero stockouts'}
          icon={XCircle}
          tone={kpis.outOfStockCount > 0 ? 'red' : 'neutral'}
          onClick={() => onNavigate('inventory')}
        />
        <KpiCard
          label="Open Requests"
          value={String(kpis.pendingRequests)}
          trend={
            hasPermission('requests', 'viewAll') ? 'In approval queue' : 'Your active queue'
          }
          icon={ClipboardList}
          tone="neutral"
          onClick={() => onNavigate('requests')}
        />
        <KpiCard
          label={`Expiring (${appConfig.lowStockAlertDays || 30}d)`}
          value={String(kpis.expiringSoonCount)}
          trend={kpis.expiringSoonCount > 0 ? 'Inspection needed' : 'None within window'}
          icon={CalendarClock}
          tone={kpis.expiringSoonCount > 0 ? 'amber' : 'neutral'}
          onClick={() => onNavigate('inventory')}
        />
      </div>

      {/* Charts Grid Row 1 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="erp-card p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Stock Movement Over Time
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Units received vs issued over the last 6 months
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#0F2A4A] dark:bg-slate-300" />
                Stock In
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#0F9D8A]" />
                Stock Out
              </span>
            </div>
          </div>

          {!hasMonthlyActivity ? (
            <ChartEmptyState
              message="No stock receipts or issuances recorded in the last 6 months."
              actionLabel={
                hasPermission('stockIn', 'create')
                  ? 'Record Stock Receipt'
                  : hasPermission('inventory', 'create')
                    ? 'Add your first item'
                    : undefined
              }
              onAction={() =>
                hasPermission('stockIn', 'create')
                  ? onNavigate('stock-in')
                  : onOpenNewItem()
              }
            />
          ) : (
            <div className="mt-6">
              <div className="relative h-52">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex flex-col justify-between pb-2"
                >
                  <div className="border-b border-dashed border-slate-100 dark:border-slate-800" />
                  <div className="border-b border-dashed border-slate-100 dark:border-slate-800" />
                  <div className="border-b border-dashed border-slate-100 dark:border-slate-800" />
                  <div className="border-b border-slate-200 dark:border-slate-800" />
                </div>

                <div className="relative z-10 flex h-full items-end justify-between gap-2 pb-2">
                  {monthlySeries.map((m) => {
                    const inH = m.inQty > 0 ? Math.max(6, Math.round((m.inQty / maxMonthlyVal) * 164)) : 3;
                    const outH = m.outQty > 0 ? Math.max(6, Math.round((m.outQty / maxMonthlyVal) * 164)) : 3;
                    const isHovered = hoveredMonth === m.key;
                    return (
                      <div
                        key={m.key}
                        onMouseEnter={() => setHoveredMonth(m.key)}
                        onMouseLeave={() => setHoveredMonth(null)}
                        className="relative flex flex-1 flex-col items-center gap-1.5"
                      >
                        {isHovered && (
                          <div className="tabular-nums absolute -top-10 z-20 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white shadow-lg dark:border-slate-700">
                            {m.label} · In: {m.inQty} · Out: {m.outQty}
                          </div>
                        )}
                        <div className="flex items-end gap-1.5">
                          <div
                            style={{ height: `${inH}px` }}
                            className="w-4 rounded-t-md bg-[#0F2A4A] transition-all duration-150 hover:opacity-90 dark:bg-slate-300 sm:w-5"
                            title={`${m.label} Stock In: ${m.inQty}`}
                          />
                          <div
                            style={{ height: `${outH}px` }}
                            className="w-4 rounded-t-md bg-[#0F9D8A] transition-all duration-150 hover:opacity-90 sm:w-5"
                            title={`${m.label} Stock Out: ${m.outQty}`}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="mt-2 flex justify-between gap-2 text-center">
                {monthlySeries.map((m) => (
                  <span
                    key={m.key}
                    className="tabular-nums flex-1 text-xs font-medium text-slate-500 dark:text-slate-400"
                  >
                    {m.label}
                  </span>
                ))}
              </div>
            </div>
          )}
        </section>

        <section className="erp-card p-6">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Stock by Category
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Active items{canViewCosts ? ' and valuation' : ''} by council category
            </p>
          </div>

          {categoryBreakdown.length === 0 ? (
            <ChartEmptyState
              message="No inventory items registered across categories yet."
              actionLabel={
                hasPermission('inventory', 'create') ? 'Add your first item' : undefined
              }
              onAction={onOpenNewItem}
            />
          ) : (
            <div className="mt-6 space-y-4">
              {categoryBreakdown.map((cat) => {
                const pct = Math.round((cat.count / Math.max(1, activeItems.length)) * 100);
                return (
                  <div key={cat.name} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {cat.name}
                      </span>
                      <span className="tabular-nums shrink-0 text-slate-500 dark:text-slate-400">
                        {cat.count} items ({cat.totalUnits} units)
                        {canViewCosts
                          ? ` · ${formatCurrency(
                              cat.totalValue,
                              appConfig.currencySymbol,
                              appConfig.currencyPosition
                            )}`
                          : ''}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        style={{ width: `${pct}%` }}
                        title={`${cat.name}: ${pct}% of active items`}
                        className="h-full rounded-full bg-[#0F2A4A] dark:bg-[#0F9D8A]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Charts Grid Row 2 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="erp-card p-6">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Top 10 Most-Used Items
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cumulative outbound issuance volume
            </p>
          </div>

          {topUsedItems.length === 0 ? (
            <ChartEmptyState
              message="Item consumption rankings will appear once stock is issued."
              actionLabel={
                hasPermission('stockOut', 'create') ? 'Issue Stock' : undefined
              }
              onAction={() => onNavigate('stock-out')}
            />
          ) : (
            <div className="mt-5 space-y-3">
              {topUsedItems.map((entry, idx) => {
                const maxUsed = Math.max(1, topUsedItems[0].usedQty);
                const pct = Math.round((entry.usedQty / maxUsed) * 100);
                return (
                  <div key={entry.itemId} className="flex items-center gap-3 text-xs">
                    <span className="tabular-nums w-5 font-mono text-slate-400">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onNavigate('inventory-detail', entry.itemId)}
                          className="truncate font-medium text-slate-800 hover:text-[#0F9D8A] hover:underline dark:text-slate-200"
                        >
                          {entry.name}
                        </button>
                        <span className="tabular-nums shrink-0 font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {entry.usedQty} {entry.unit}
                        </span>
                      </div>
                      <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          style={{ width: `${pct}%` }}
                          className="h-full rounded-full bg-[#0F9D8A]"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="erp-card p-6">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Usage by Department
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Total units issued across council departments
            </p>
          </div>

          {departmentUsage.length === 0 ? (
            <ChartEmptyState
              message="Departmental usage totals will appear once items are issued."
              actionLabel={
                hasPermission('stockOut', 'create') ? 'Issue Stock' : undefined
              }
              onAction={() => onNavigate('stock-out')}
            />
          ) : (
            <div className="mt-5 space-y-4">
              {departmentUsage.map((dept) => {
                const maxDept = Math.max(1, departmentUsage[0].usedQty);
                const pct = Math.round((dept.usedQty / maxDept) * 100);
                return (
                  <div key={dept.name} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                        {dept.name}
                      </span>
                      <span className="tabular-nums shrink-0 font-mono font-semibold text-slate-700 dark:text-slate-300">
                        {dept.usedQty} units
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        style={{ width: `${pct}%` }}
                        className="h-full rounded-full bg-[#0F2A4A] dark:bg-[#0F9D8A]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Panels */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="erp-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Needs Attention
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Low-stock, out-of-stock, and expiring items
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="text-xs font-semibold text-[#0F9D8A] hover:underline"
            >
              View All
            </button>
          </div>

          {attentionItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Sparkles className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                All stock levels are healthy
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                No items are below threshold or expiring soon.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                  <tr>
                    <th className="px-6 py-3 font-semibold">Item</th>
                    <th className="px-4 py-3 text-right font-semibold">Qty</th>
                    <th className="px-6 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {attentionItems.map(({ item, reason }) => {
                    const status = getStockStatus(item.currentQty, item.reorderLevel);
                    const underFive = isLowStockUnderFive(item.currentQty, item.isArchived);
                    const isZero = item.currentQty <= 0;
                    return (
                      <tr
                        key={item.id}
                        onClick={() => onNavigate('inventory-detail', item.id)}
                        className="cursor-pointer hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-6 py-3">
                          <p className="font-medium text-slate-900 dark:text-slate-100">
                            {item.name}
                          </p>
                          <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="font-mono">{item.itemCode}</span> · {reason}
                          </p>
                        </td>
                        <td
                          className={`tabular-nums whitespace-nowrap px-4 py-3 text-right font-mono font-semibold ${
                            isZero
                              ? 'text-red-700 dark:text-red-400'
                              : underFive
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {item.currentQty} {item.unitName}
                        </td>
                        <td className="whitespace-nowrap px-6 py-3">
                          <StatusBadge status={status} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="erp-card p-6">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Recent Activity
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Latest recorded movements across council storerooms
            </p>
          </div>

          {recentMovements.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No stock movements yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Receipts, issuances, transfers, and stock counts will appear here chronologically.
              </p>
            </div>
          ) : (
            <ol className="relative mt-5 space-y-5 before:absolute before:bottom-2 before:left-[9px] before:top-2 before:w-px before:bg-slate-200 dark:before:bg-slate-800">
              {recentMovements.map((mov) => {
                const isPositive = mov.quantityChange >= 0;
                return (
                  <li key={mov.id} className="relative flex items-start justify-between gap-4 pl-7">
                    <span
                      aria-hidden="true"
                      className={`absolute left-0 top-1 flex h-[19px] w-[19px] items-center justify-center rounded-full border-2 border-white dark:border-slate-900 ${
                        mov.movementType === 'transfer'
                          ? 'bg-[#0F9D8A]'
                          : isPositive
                            ? 'bg-emerald-500'
                            : 'bg-red-500'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onNavigate('inventory-detail', mov.itemId)}
                        className="truncate text-left text-sm font-medium text-slate-900 hover:text-[#0F9D8A] hover:underline dark:text-slate-100"
                      >
                        {mov.itemName}
                      </button>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {mov.reason} · by {mov.performedByName}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <span
                        className={`tabular-nums font-mono text-xs font-semibold ${
                          mov.movementType === 'transfer'
                            ? 'text-[#0F9D8A]'
                            : isPositive
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {mov.movementType === 'transfer'
                          ? 'Transfer'
                          : `${isPositive ? '+' : ''}${mov.quantityChange} ${mov.unitName}`}
                      </span>
                      <p className="tabular-nums mt-0.5 text-[11px] text-slate-400">
                        {formatDate(mov.effectiveDate || mov.createdAt, dateFmt, tz)}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      {/* Recent Procurement Activity (role-gated) */}
      {canViewProcurement && (
        <section className="erp-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Recent Procurement &amp; Purchase Orders
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Latest council vendor orders and delivery status
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('suppliers')}
              className="text-xs font-semibold text-[#0F9D8A] hover:underline"
            >
              Manage POs
            </button>
          </div>
          {recentPurchaseOrders.length === 0 ? (
            <p className="px-6 py-8 text-center text-xs text-slate-500">
              No purchase orders issued yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                  <tr>
                    <th className="px-6 py-3">PO No.</th>
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Supplier</th>
                    <th className="px-4 py-3 text-right">Received / Ordered</th>
                    <th className="px-6 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentPurchaseOrders.map((po) => (
                    <tr
                      key={po.id}
                      onClick={() => onNavigate('suppliers')}
                      className="cursor-pointer hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-6 py-3 font-mono font-semibold text-[#0F2A4A] dark:text-teal-400">
                        {po.poNumber}
                      </td>
                      <td className="px-4 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {formatDate(po.orderDate, dateFmt, tz)}
                      </td>
                      <td className="px-4 py-3 font-medium">{po.supplierName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {po.totalReceivedQty} / {po.totalOrderedQty}
                      </td>
                      <td className="px-6 py-3">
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  trend,
  icon: Icon,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  trend: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  tone: 'neutral' | 'teal' | 'amber' | 'red';
  onClick: () => void;
}) {
  const topBorder =
    tone === 'red'
      ? 'border-t-2 border-t-red-600'
      : tone === 'amber'
        ? 'border-t-2 border-t-amber-500'
        : tone === 'teal'
          ? 'border-t-2 border-t-[#0F9D8A]'
          : '';

  const iconCircle =
    tone === 'red'
      ? 'bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400'
      : tone === 'amber'
        ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'
        : tone === 'teal'
          ? 'bg-teal-50 text-[#0F9D8A] dark:bg-teal-950/60 dark:text-teal-400'
          : 'bg-slate-100 text-[#0F2A4A] dark:bg-slate-800 dark:text-slate-200';

  return (
    <button
      type="button"
      onClick={onClick}
      className={`erp-card ${topBorder} flex flex-col justify-between p-6 text-left hover:border-slate-300 dark:hover:border-slate-700`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{label}</p>
        <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${iconCircle}`}>
          <Icon className="h-4 w-4" strokeWidth={1.75} />
        </div>
      </div>
      <div className="mt-3">
        <p className="tabular-nums truncate text-xl font-semibold text-slate-900 dark:text-slate-100 sm:text-2xl">
          {value}
        </p>
        <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">{trend}</p>
      </div>
    </button>
  );
}

function ChartEmptyState({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-center">
      <svg
        width="88"
        height="64"
        viewBox="0 0 88 64"
        fill="none"
        aria-hidden="true"
        className="text-slate-300 dark:text-slate-700"
      >
        <rect x="8" y="34" width="12" height="22" rx="3" fill="currentColor" />
        <rect x="26" y="22" width="12" height="34" rx="3" fill="currentColor" opacity="0.7" />
        <rect x="44" y="28" width="12" height="28" rx="3" fill="currentColor" />
        <rect x="62" y="14" width="12" height="42" rx="3" fill="#0F9D8A" opacity="0.35" />
        <line x1="4" y1="58" x2="84" y2="58" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <p className="mt-3 max-w-xs text-xs text-slate-500 dark:text-slate-400">{message}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2A4A] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-teal-300"
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
          {actionLabel}
        </button>
      )}
    </div>
  );
}
