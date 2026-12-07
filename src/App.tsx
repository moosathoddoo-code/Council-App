import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import {
  db,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '@/src/firebase/client';
import { recordAuditLog } from '@/src/firebase/seedService';
import { ThemeProvider } from '@/src/context/ThemeContext';
import { LanguageProvider, useLanguage } from '@/src/context/LanguageContext';
import { ToastProvider, useToast } from '@/src/context/ToastContext';
import { AuthProvider, useAuth } from '@/src/context/AuthContext';
import { ErrorBoundary } from '@/src/components/common/ErrorBoundary';
import { ConfirmDialog } from '@/src/components/common/ConfirmDialog';
import { LoginPage } from '@/src/components/auth/LoginPage';
import { AppShell } from '@/src/components/layout/AppShell';
import { DashboardView } from '@/src/components/dashboard/DashboardView';
import { InventoryView } from '@/src/components/inventory/InventoryView';
import { ItemDetailView } from '@/src/components/inventory/ItemDetailView';
import { ItemFormModal } from '@/src/components/inventory/ItemFormModal';
import { CsvImportModal } from '@/src/components/inventory/CsvImportModal';
import { PermissionsMatrixView } from '@/src/components/admin/PermissionsMatrixView';
import { UserManagementView } from '@/src/components/admin/UserManagementView';
import { SettingsAndAuditView } from '@/src/components/admin/SettingsAndAuditView';
import { HelpGuideView } from '@/src/components/help/HelpGuideView';
import { StockInView } from '@/src/components/stock/StockInView';
import { StockOutView } from '@/src/components/stock/StockOutView';
import { StockRequestsView } from '@/src/components/requests/StockRequestsView';
import { SuppliersAndPOView } from '@/src/components/procurement/SuppliersAndPOView';
import { StockCountAndTransferView } from '@/src/components/stock/StockCountAndTransferView';
import { ReportsView } from '@/src/components/reports/ReportsView';
import type {
  AppNotification,
  AppRoute,
  AuditLog,
  HistoryPaginationState,
  HistoryWindowRange,
  InventoryItem,
  ItemCost,
  ItemWithCost,
  MasterLookup,
  OlderRecordsToggleState,
  PurchaseOrder,
  RoleDefinition,
  StockCountRecord,
  StockMovement,
  StockRequest,
  SupplierRecord,
  UserDirectoryEntry,
} from '@/src/types/inventory';

const HISTORY_PAGE_SIZE = 200;
const NOTIFICATIONS_LIMIT = 50;

function getHistoryCutoff(range: HistoryWindowRange): Timestamp | null {
  if (range === 'all') return null;
  const days = range === '90d' ? 90 : 365;
  return Timestamp.fromDate(new Date(Date.now() - days * 24 * 60 * 60 * 1000));
}

function getTwelveMonthCutoff(): Timestamp {
  return Timestamp.fromDate(new Date(Date.now() - 365 * 24 * 60 * 60 * 1000));
}

function parseHashRoute(): { route: AppRoute; itemId: string | null } {
  const raw = window.location.hash.replace(/^#\/?/, '').trim();
  if (!raw) return { route: 'dashboard', itemId: null };
  const [segment, param] = raw.split('/');
  if (segment === 'inventory' && param) {
    return { route: 'inventory-detail', itemId: param };
  }
  const validRoutes: AppRoute[] = [
    'dashboard',
    'inventory',
    'stock-in',
    'stock-out',
    'requests',
    'suppliers',
    'stock-count',
    'reports',
    'admin-users',
    'admin-roles',
    'admin-settings',
    'admin-audit',
    'help',
  ];
  if (validRoutes.includes(segment as AppRoute)) {
    return { route: segment as AppRoute, itemId: null };
  }
  return { route: 'dashboard', itemId: null };
}

function AuthenticatedWorkspace() {
  const { userProfile, hasPermission } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();

  const initial = parseHashRoute();
  const [currentRoute, setCurrentRoute] = useState<AppRoute>(initial.route);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(initial.itemId);
  const [inventoryStatusFilter, setInventoryStatusFilter] = useState<string>('all');

  // Firestore synchronized collections
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [categories, setCategories] = useState<MasterLookup[]>([]);
  const [units, setUnits] = useState<MasterLookup[]>([]);
  const [departments, setDepartments] = useState<MasterLookup[]>([]);
  const [locations, setLocations] = useState<MasterLookup[]>([]);
  const [rawItems, setRawItems] = useState<InventoryItem[]>([]);
  const [costMap, setCostMap] = useState<Record<string, number>>({});
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [stockCounts, setStockCounts] = useState<StockCountRecord[]>([]);
  const [userDirectory, setUserDirectory] = useState<UserDirectoryEntry[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  // Bounded & paginated movements
  const [movementsRange, setMovementsRange] = useState<HistoryWindowRange>('90d');
  const [headMovements, setHeadMovements] = useState<StockMovement[]>([]);
  const [pagedMovements, setPagedMovements] = useState<StockMovement[]>([]);
  const [movementsCursor, setMovementsCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMoreMovements, setHasMoreMovements] = useState(false);
  const [loadingMoreMovements, setLoadingMoreMovements] = useState(false);
  const movementsPagedRef = useRef(false);

  // Bounded & paginated audit logs
  const [auditRange, setAuditRange] = useState<HistoryWindowRange>('90d');
  const [headAuditLogs, setHeadAuditLogs] = useState<AuditLog[]>([]);
  const [pagedAuditLogs, setPagedAuditLogs] = useState<AuditLog[]>([]);
  const [auditCursor, setAuditCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreAuditLogs, setHasMoreAuditLogs] = useState(false);
  const [loadingMoreAuditLogs, setLoadingMoreAuditLogs] = useState(false);
  const [auditLoading, setAuditLoading] = useState(true);
  const auditPagedRef = useRef(false);

  // Bounded requests & purchase orders (default last 12 months)
  const [showOlderRequests, setShowOlderRequests] = useState(false);
  const [requests, setRequests] = useState<StockRequest[]>([]);
  const [showOlderPOs, setShowOlderPOs] = useState(false);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);

  const [dataLoading, setDataLoading] = useState(true);
  const [sectionErrors, setSectionErrors] = useState<Partial<Record<string, string>>>({});
  const [errorsDismissed, setErrorsDismissed] = useState(false);

  // Inventory modals
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ItemWithCost | null>(null);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<ItemWithCost | null>(null);
  const [archiving, setArchiving] = useState(false);

  const reportSectionError = useCallback((section: string, err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Firestore listener error on ${section}:`, msg);
    setDataLoading(false);
    setErrorsDismissed(false);
    setSectionErrors((prev) => ({ ...prev, [section]: msg }));
  }, []);

  const clearSectionError = useCallback((section: string) => {
    setSectionErrors((prev) => {
      if (!(section in prev)) return prev;
      const next = { ...prev };
      delete next[section];
      return next;
    });
  }, []);

  const canViewCosts =
    hasPermission('inventory', 'viewCosts') || hasPermission('reports', 'viewFinancial');
  const canSeeCouncilRequests =
    userProfile?.role === 'administrator' ||
    hasPermission('requests', 'viewAll') ||
    hasPermission('requests', 'approve');
  const canViewRequests = hasPermission('requests', 'view');
  const canReadInventory =
    hasPermission('inventory', 'view') ||
    hasPermission('stockIn', 'view') ||
    hasPermission('stockOut', 'view') ||
    hasPermission('requests', 'view') ||
    hasPermission('suppliers', 'view') ||
    hasPermission('stockCount', 'view') ||
    hasPermission('reports', 'view') ||
    hasPermission('dashboard', 'view');
  const canReadMovements =
    hasPermission('inventory', 'view') ||
    hasPermission('stockIn', 'view') ||
    hasPermission('stockOut', 'view') ||
    hasPermission('stockCount', 'view') ||
    hasPermission('reports', 'view') ||
    hasPermission('dashboard', 'view');
  const canReadSuppliers =
    hasPermission('suppliers', 'view') ||
    hasPermission('inventory', 'create') ||
    hasPermission('stockIn', 'view') ||
    hasPermission('reports', 'view');
  const canReadPurchaseOrders =
    hasPermission('suppliers', 'view') ||
    hasPermission('stockIn', 'view') ||
    hasPermission('reports', 'view') ||
    hasPermission('dashboard', 'view');
  const canReadStockCounts =
    hasPermission('stockCount', 'view') ||
    hasPermission('reports', 'view') ||
    hasPermission('dashboard', 'view');
  const canReadAuditLogs = hasPermission('administration', 'viewAuditLogs');

  const isRouteAllowed = useCallback(
    (route: AppRoute): boolean => {
      switch (route) {
        case 'dashboard':
          return hasPermission('dashboard', 'view');
        case 'inventory':
        case 'inventory-detail':
          return hasPermission('inventory', 'view');
        case 'stock-in':
          return hasPermission('stockIn', 'view');
        case 'stock-out':
          return hasPermission('stockOut', 'view');
        case 'requests':
          return hasPermission('requests', 'view');
        case 'suppliers':
          return hasPermission('suppliers', 'view');
        case 'stock-count':
          return hasPermission('stockCount', 'view');
        case 'reports':
          return hasPermission('reports', 'view');
        case 'admin-users':
          return hasPermission('administration', 'manageUsers');
        case 'admin-roles':
          return hasPermission('administration', 'manageRoles');
        case 'admin-settings':
          return hasPermission('administration', 'manageSettings');
        case 'admin-audit':
          return hasPermission('administration', 'viewAuditLogs');
        case 'help':
          return true;
      }
    },
    [hasPermission]
  );

  const getDefaultRoute = useCallback((): AppRoute => {
    if (hasPermission('dashboard', 'view')) return 'dashboard';
    if (hasPermission('inventory', 'view')) return 'inventory';
    if (hasPermission('stockIn', 'view')) return 'stock-in';
    if (hasPermission('stockOut', 'view')) return 'stock-out';
    if (hasPermission('requests', 'view')) return 'requests';
    if (hasPermission('suppliers', 'view')) return 'suppliers';
    if (hasPermission('stockCount', 'view')) return 'stock-count';
    return 'help';
  }, [hasPermission]);

  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute();
      setCurrentRoute(parsed.route);
      setSelectedItemId(parsed.itemId);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((route: AppRoute, param?: string) => {
    setCurrentRoute(route);
    if (route === 'inventory-detail' && param) {
      setSelectedItemId(param);
      window.location.hash = `#/inventory/${param}`;
    } else if (route === 'inventory') {
      setSelectedItemId(null);
      setInventoryStatusFilter(param || 'all');
      window.location.hash = `#/${route}`;
    } else {
      setSelectedItemId(null);
      setInventoryStatusFilter('all');
      window.location.hash = `#/${route}`;
    }
  }, []);

  useEffect(() => {
    if (!userProfile) return;
    if (!isRouteAllowed(currentRoute)) {
      const target = getDefaultRoute();
      if (target !== currentRoute) {
        navigate(target);
      }
    }
  }, [userProfile, currentRoute, isRouteAllowed, getDefaultRoute, navigate]);

  // Core master lookups, catalogue, costs, suppliers, counts, directory & split notifications
  useEffect(() => {
    if (!userProfile) return;
    setDataLoading(true);
    setSectionErrors({});
    const unsubs: (() => void)[] = [];

    const listenLookup = (
      col: string,
      setter: React.Dispatch<React.SetStateAction<MasterLookup[]>>
    ) => {
      const q = query(collection(db, col), where('orgId', '==', 'council'));
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            clearSectionError(col);
            const list = snap.docs.map((d) => d.data() as MasterLookup);
            list.sort((a, b) => a.name.localeCompare(b.name));
            setter(list);
          },
          (err) => reportSectionError(col, err)
        )
      );
    };

    listenLookup('categories', setCategories);
    listenLookup('units', setUnits);
    listenLookup('departments', setDepartments);
    listenLookup('locations', setLocations);

    unsubs.push(
      onSnapshot(
        query(collection(db, 'roles'), where('orgId', '==', 'council')),
        (snap) => {
          clearSectionError('roles');
          setRoles(snap.docs.map((d) => d.data() as RoleDefinition));
        },
        (err) => reportSectionError('roles', err)
      )
    );

    if (canReadInventory) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'items'), where('orgId', '==', 'council')),
          (snap) => {
            clearSectionError('items');
            setRawItems(snap.docs.map((d) => d.data() as InventoryItem));
            setDataLoading(false);
          },
          (err) => reportSectionError('items', err)
        )
      );
    } else {
      setRawItems([]);
      setDataLoading(false);
    }

    if (canViewCosts) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'itemCosts'), where('orgId', '==', 'council')),
          (snap) => {
            clearSectionError('itemCosts');
            const nextMap: Record<string, number> = {};
            snap.docs.forEach((d) => {
              const costDoc = d.data() as ItemCost;
              nextMap[costDoc.itemId] = costDoc.unitCost;
            });
            setCostMap(nextMap);
          },
          (err) => reportSectionError('itemCosts', err)
        )
      );
    } else {
      setCostMap({});
    }

    if (canReadSuppliers) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'suppliers'), where('orgId', '==', 'council')),
          (snap) => {
            clearSectionError('suppliers');
            setSuppliers(snap.docs.map((d) => d.data() as SupplierRecord));
          },
          (err) => reportSectionError('suppliers', err)
        )
      );
    } else {
      setSuppliers([]);
    }

    if (canReadStockCounts) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'stockCounts'), where('orgId', '==', 'council')),
          (snap) => {
            clearSectionError('stockCounts');
            setStockCounts(snap.docs.map((d) => d.data() as StockCountRecord));
          },
          (err) => reportSectionError('stockCounts', err)
        )
      );
    } else {
      setStockCounts([]);
    }

    unsubs.push(
      onSnapshot(
        query(collection(db, 'userDirectory'), where('orgId', '==', 'council')),
        (snap) => {
          clearSectionError('userDirectory');
          const list = snap.docs.map((d) => d.data() as UserDirectoryEntry);
          list.sort((a, b) => a.fullName.localeCompare(b.fullName));
          setUserDirectory(list);
        },
        (err) => reportSectionError('userDirectory', err)
      )
    );

    // Split notifications listener: personal notifications + council-wide broadcast ('')
    let personalNotifs: AppNotification[] = [];
    let broadcastNotifs: AppNotification[] = [];
    const syncNotifications = () => {
      const merged = new Map<string, AppNotification>();
      personalNotifs.forEach((n) => merged.set(n.id, n));
      broadcastNotifs.forEach((n) => merged.set(n.id, n));
      const list = Array.from(merged.values());
      list.sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
        return tb - ta;
      });
      setNotifications(list.slice(0, NOTIFICATIONS_LIMIT));
    };

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'notifications'),
          where('orgId', '==', 'council'),
          where('recipientUid', '==', userProfile.uid),
          orderBy('createdAt', 'desc'),
          limit(NOTIFICATIONS_LIMIT)
        ),
        (snap) => {
          clearSectionError('notifications');
          personalNotifs = snap.docs.map((d) => d.data() as AppNotification);
          syncNotifications();
        },
        (err) => reportSectionError('notifications', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'notifications'),
          where('orgId', '==', 'council'),
          where('recipientUid', '==', ''),
          orderBy('createdAt', 'desc'),
          limit(NOTIFICATIONS_LIMIT)
        ),
        (snap) => {
          clearSectionError('notifications');
          broadcastNotifs = snap.docs.map((d) => d.data() as AppNotification);
          syncNotifications();
        },
        (err) => reportSectionError('notifications', err)
      )
    );

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [
    userProfile,
    canReadInventory,
    canViewCosts,
    canReadSuppliers,
    canReadStockCounts,
    clearSectionError,
    reportSectionError,
  ]);

  // Bounded stockMovements listener (default last 90 days, limit 200)
  useEffect(() => {
    movementsPagedRef.current = false;
    setPagedMovements([]);
    setMovementsCursor(null);
    setHasMoreMovements(false);

    if (!userProfile || !canReadMovements) {
      setHeadMovements([]);
      return;
    }

    const cutoff = getHistoryCutoff(movementsRange);
    const constraints: QueryConstraint[] = [
      where('orgId', '==', 'council'),
      ...(cutoff ? [where('createdAt', '>=', cutoff)] : []),
      orderBy('createdAt', 'desc'),
      limit(HISTORY_PAGE_SIZE),
    ];

    const unsub = onSnapshot(
      query(collection(db, 'stockMovements'), ...constraints),
      (snap) => {
        clearSectionError('stockMovements');
        setHeadMovements(snap.docs.map((d) => d.data() as StockMovement));
        if (!movementsPagedRef.current) {
          setMovementsCursor(snap.docs[snap.docs.length - 1] ?? null);
          setHasMoreMovements(snap.docs.length === HISTORY_PAGE_SIZE);
        }
      },
      (err) => reportSectionError('stockMovements', err)
    );

    return () => unsub();
  }, [userProfile, canReadMovements, movementsRange, clearSectionError, reportSectionError]);

  const handleLoadMoreMovements = useCallback(async () => {
    if (!movementsCursor || loadingMoreMovements) return;
    setLoadingMoreMovements(true);
    movementsPagedRef.current = true;
    try {
      const cutoff = getHistoryCutoff(movementsRange);
      const constraints: QueryConstraint[] = [
        where('orgId', '==', 'council'),
        ...(cutoff ? [where('createdAt', '>=', cutoff)] : []),
        orderBy('createdAt', 'desc'),
        startAfter(movementsCursor),
        limit(HISTORY_PAGE_SIZE),
      ];
      const snap = await getDocs(query(collection(db, 'stockMovements'), ...constraints));
      const extra = snap.docs.map((d) => d.data() as StockMovement);
      setPagedMovements((prev) => {
        const map = new Map(prev.map((m) => [m.id, m]));
        extra.forEach((m) => map.set(m.id, m));
        return Array.from(map.values());
      });
      setMovementsCursor(snap.docs[snap.docs.length - 1] ?? null);
      setHasMoreMovements(snap.docs.length === HISTORY_PAGE_SIZE);
      clearSectionError('stockMovements');
    } catch (err) {
      reportSectionError('stockMovements', err);
    } finally {
      setLoadingMoreMovements(false);
    }
  }, [movementsCursor, loadingMoreMovements, movementsRange, clearSectionError, reportSectionError]);

  // Bounded auditLogs listener (single shared subscription, default last 90 days, limit 200)
  useEffect(() => {
    auditPagedRef.current = false;
    setPagedAuditLogs([]);
    setAuditCursor(null);
    setHasMoreAuditLogs(false);

    if (!userProfile || !canReadAuditLogs) {
      setHeadAuditLogs([]);
      setAuditLoading(false);
      return;
    }

    setAuditLoading(true);
    const cutoff = getHistoryCutoff(auditRange);
    const constraints: QueryConstraint[] = [
      where('orgId', '==', 'council'),
      ...(cutoff ? [where('createdAt', '>=', cutoff)] : []),
      orderBy('createdAt', 'desc'),
      limit(HISTORY_PAGE_SIZE),
    ];

    const unsub = onSnapshot(
      query(collection(db, 'auditLogs'), ...constraints),
      (snap) => {
        clearSectionError('auditLogs');
        setHeadAuditLogs(snap.docs.map((d) => d.data() as AuditLog));
        setAuditLoading(false);
        if (!auditPagedRef.current) {
          setAuditCursor(snap.docs[snap.docs.length - 1] ?? null);
          setHasMoreAuditLogs(snap.docs.length === HISTORY_PAGE_SIZE);
        }
      },
      (err) => {
        setAuditLoading(false);
        reportSectionError('auditLogs', err);
      }
    );

    return () => unsub();
  }, [userProfile, canReadAuditLogs, auditRange, clearSectionError, reportSectionError]);

  const handleLoadMoreAuditLogs = useCallback(async () => {
    if (!auditCursor || loadingMoreAuditLogs) return;
    setLoadingMoreAuditLogs(true);
    auditPagedRef.current = true;
    try {
      const cutoff = getHistoryCutoff(auditRange);
      const constraints: QueryConstraint[] = [
        where('orgId', '==', 'council'),
        ...(cutoff ? [where('createdAt', '>=', cutoff)] : []),
        orderBy('createdAt', 'desc'),
        startAfter(auditCursor),
        limit(HISTORY_PAGE_SIZE),
      ];
      const snap = await getDocs(query(collection(db, 'auditLogs'), ...constraints));
      const extra = snap.docs.map((d) => d.data() as AuditLog);
      setPagedAuditLogs((prev) => {
        const map = new Map(prev.map((a) => [a.id, a]));
        extra.forEach((a) => map.set(a.id, a));
        return Array.from(map.values());
      });
      setAuditCursor(snap.docs[snap.docs.length - 1] ?? null);
      setHasMoreAuditLogs(snap.docs.length === HISTORY_PAGE_SIZE);
      clearSectionError('auditLogs');
    } catch (err) {
      reportSectionError('auditLogs', err);
    } finally {
      setLoadingMoreAuditLogs(false);
    }
  }, [auditCursor, loadingMoreAuditLogs, auditRange, clearSectionError, reportSectionError]);

  // Bounded stockRequests listener (default last 12 months, toggleable to all)
  useEffect(() => {
    if (!userProfile) return;
    const unsubs: (() => void)[] = [];
    const cutoff = showOlderRequests ? null : getTwelveMonthCutoff();

    if (canSeeCouncilRequests) {
      const constraints: QueryConstraint[] = [
        where('orgId', '==', 'council'),
        ...(cutoff ? [where('createdAt', '>=', cutoff)] : []),
        orderBy('createdAt', 'desc'),
      ];
      unsubs.push(
        onSnapshot(
          query(collection(db, 'stockRequests'), ...constraints),
          (snap) => {
            clearSectionError('stockRequests');
            setRequests(snap.docs.map((d) => d.data() as StockRequest));
          },
          (err) => reportSectionError('stockRequests', err)
        )
      );
    } else if (canViewRequests) {
      let byRequester: StockRequest[] = [];
      let byCreator: StockRequest[] = [];
      const syncStaffRequests = () => {
        const merged = new Map<string, StockRequest>();
        byRequester.forEach((r) => merged.set(r.id, r));
        byCreator.forEach((r) => merged.set(r.id, r));
        const list = Array.from(merged.values());
        list.sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        });
        setRequests(list);
      };
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'stockRequests'),
            where('requestedByUid', '==', userProfile.uid),
            ...(cutoff ? [where('createdAt', '>=', cutoff)] : []),
            orderBy('createdAt', 'desc')
          ),
          (snap) => {
            clearSectionError('stockRequests');
            byRequester = snap.docs.map((d) => d.data() as StockRequest);
            syncStaffRequests();
          },
          (err) => reportSectionError('stockRequests', err)
        )
      );
      unsubs.push(
        onSnapshot(
          query(
            collection(db, 'stockRequests'),
            where('createdByUid', '==', userProfile.uid),
            ...(cutoff ? [where('createdAt', '>=', cutoff)] : []),
            orderBy('createdAt', 'desc')
          ),
          (snap) => {
            clearSectionError('stockRequests');
            byCreator = snap.docs.map((d) => d.data() as StockRequest);
            syncStaffRequests();
          },
          (err) => reportSectionError('stockRequests', err)
        )
      );
    } else {
      setRequests([]);
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [
    userProfile,
    canSeeCouncilRequests,
    canViewRequests,
    showOlderRequests,
    clearSectionError,
    reportSectionError,
  ]);

  // Bounded purchaseOrders listener (default last 12 months, toggleable to all)
  useEffect(() => {
    if (!userProfile || !canReadPurchaseOrders) {
      setPurchaseOrders([]);
      return;
    }

    const cutoff = showOlderPOs ? null : getTwelveMonthCutoff();
    const constraints: QueryConstraint[] = [
      where('orgId', '==', 'council'),
      ...(cutoff ? [where('createdAt', '>=', cutoff)] : []),
      orderBy('createdAt', 'desc'),
    ];

    const unsub = onSnapshot(
      query(collection(db, 'purchaseOrders'), ...constraints),
      (snap) => {
        clearSectionError('purchaseOrders');
        setPurchaseOrders(snap.docs.map((d) => d.data() as PurchaseOrder));
      },
      (err) => reportSectionError('purchaseOrders', err)
    );

    return () => unsub();
  }, [userProfile, canReadPurchaseOrders, showOlderPOs, clearSectionError, reportSectionError]);

  const movements: StockMovement[] = useMemo(() => {
    const merged = new Map<string, StockMovement>();
    headMovements.forEach((m) => merged.set(m.id, m));
    pagedMovements.forEach((m) => {
      if (!merged.has(m.id)) merged.set(m.id, m);
    });
    const list = Array.from(merged.values());
    list.sort((a, b) => {
      const da = String(a.effectiveDate || '');
      const dbDate = String(b.effectiveDate || '');
      if (da !== dbDate) return dbDate.localeCompare(da);
      const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
      const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
      return tb - ta;
    });
    return list;
  }, [headMovements, pagedMovements]);

  const auditLogs: AuditLog[] = useMemo(() => {
    const merged = new Map<string, AuditLog>();
    headAuditLogs.forEach((a) => merged.set(a.id, a));
    pagedAuditLogs.forEach((a) => {
      if (!merged.has(a.id)) merged.set(a.id, a);
    });
    const list = Array.from(merged.values());
    list.sort((a, b) => {
      const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
      const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
      return tb - ta;
    });
    return list;
  }, [headAuditLogs, pagedAuditLogs]);

  const movementsWindow: HistoryPaginationState = useMemo(
    () => ({
      range: movementsRange,
      onRangeChange: setMovementsRange,
      hasMore: hasMoreMovements,
      loadingMore: loadingMoreMovements,
      onLoadMore: () => {
        void handleLoadMoreMovements();
      },
    }),
    [movementsRange, hasMoreMovements, loadingMoreMovements, handleLoadMoreMovements]
  );

  const auditWindow: HistoryPaginationState = useMemo(
    () => ({
      range: auditRange,
      onRangeChange: setAuditRange,
      hasMore: hasMoreAuditLogs,
      loadingMore: loadingMoreAuditLogs,
      onLoadMore: () => {
        void handleLoadMoreAuditLogs();
      },
    }),
    [auditRange, hasMoreAuditLogs, loadingMoreAuditLogs, handleLoadMoreAuditLogs]
  );

  const requestsWindow: OlderRecordsToggleState = useMemo(
    () => ({
      showOlder: showOlderRequests,
      onToggleShowOlder: () => setShowOlderRequests((v) => !v),
    }),
    [showOlderRequests]
  );

  const poWindow: OlderRecordsToggleState = useMemo(
    () => ({
      showOlder: showOlderPOs,
      onToggleShowOlder: () => setShowOlderPOs((v) => !v),
    }),
    [showOlderPOs]
  );

  const items: ItemWithCost[] = useMemo(
    () =>
      rawItems.map((it) => ({
        ...it,
        ...(canViewCosts ? { unitCost: costMap[it.id] ?? 0 } : {}),
      })),
    [rawItems, costMap, canViewCosts]
  );

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? null,
    [items, selectedItemId]
  );

  const hasSampleItems = useMemo(() => rawItems.some((i) => i.isSample), [rawItems]);
  const hasSampleUsers = useMemo(() => userDirectory.some((u) => u.isSample), [userDirectory]);
  const samplePresent = hasSampleItems || hasSampleUsers;

  const pendingRequestsCount = useMemo(
    () =>
      requests.filter(
        (r) =>
          r.status !== 'completed' &&
          r.status !== 'rejected' &&
          r.status !== 'cancelled' &&
          r.status !== 'draft'
      ).length,
    [requests]
  );

  const approvedIssuableRequests = useMemo(
    () =>
      requests.filter(
        (r) =>
          r.status === 'approved' ||
          r.status === 'president_approved' ||
          r.status === 'secretary_approved' ||
          r.status === 'partially_issued'
      ),
    [requests]
  );

  const activeSectionErrors = useMemo(() => Object.entries(sectionErrors), [sectionErrors]);

  const handleMarkNotificationRead = async (notifId: string) => {
    try {
      await updateDoc(doc(db, 'notifications', notifId), { isRead: true });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `notifications/${notifId}`);
    }
  };

  const handleConfirmArchive = async () => {
    if (!archiveTarget || !userProfile) return;
    setArchiving(true);
    const nextArchived = !archiveTarget.isArchived;
    try {
      await updateDoc(doc(db, 'items', archiveTarget.id), {
        isArchived: nextArchived,
        updatedByUid: userProfile.uid,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        action: nextArchived ? 'ITEM_ARCHIVED' : 'ITEM_RESTORED',
        module: 'inventory',
        targetId: archiveTarget.id,
        targetLabel: `${archiveTarget.itemCode} — ${archiveTarget.name}`,
        details: `${nextArchived ? 'Archived' : 'Restored'} inventory item ${archiveTarget.name} (${archiveTarget.itemCode}).`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });
      showToast(
        nextArchived ? 'Item archived' : 'Item restored',
        'info',
        `${archiveTarget.itemCode} — ${archiveTarget.name}`
      );
      setArchiveTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `items/${archiveTarget.id}`);
    } finally {
      setArchiving(false);
    }
  };

  const renderMainContent = () => {
    if (!isRouteAllowed(currentRoute)) {
      return (
        <div className="erp-card mx-auto max-w-lg border-red-200 p-8 text-center dark:border-red-900/60">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/60 dark:text-red-400">
            <ShieldAlert className="h-6 w-6" strokeWidth={1.75} />
          </div>
          <h2 className="mt-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
            Access Restricted
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Your current role ({userProfile?.role.replace('_', ' ')}) does not have permission to
            view this module.
          </p>
          <button
            type="button"
            onClick={() => navigate(getDefaultRoute())}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F]"
          >
            <ArrowLeft className="h-4 w-4" strokeWidth={1.75} />
            {hasPermission('dashboard', 'view') ? 'Return to Dashboard' : 'Go to Inventory Catalogue'}
          </button>
        </div>
      );
    }

    switch (currentRoute) {
      case 'dashboard':
        return (
          <DashboardView
            items={items}
            movements={movements}
            requests={requests}
            purchaseOrders={purchaseOrders}
            auditLogs={auditLogs}
            loading={dataLoading}
            onNavigate={navigate}
            onOpenNewItem={() => {
              setEditingItem(null);
              setItemModalOpen(true);
            }}
          />
        );
      case 'inventory':
        return (
          <InventoryView
            items={items}
            categories={categories}
            locations={locations}
            loading={dataLoading}
            initialStatusFilter={inventoryStatusFilter}
            onViewItem={(id) => navigate('inventory-detail', id)}
            onAddItem={() => {
              setEditingItem(null);
              setItemModalOpen(true);
            }}
            onEditItem={(item) => {
              setEditingItem(item);
              setItemModalOpen(true);
            }}
            onToggleArchive={(item) => setArchiveTarget(item)}
            onOpenCsvImport={() => setCsvImportOpen(true)}
          />
        );
      case 'inventory-detail':
        return (
          <ItemDetailView
            item={selectedItem}
            movements={movements}
            onBack={() => navigate('inventory')}
            onEdit={(item) => {
              setEditingItem(item);
              setItemModalOpen(true);
            }}
            onToggleArchive={(item) => setArchiveTarget(item)}
          />
        );
      case 'admin-roles':
        return <PermissionsMatrixView roles={roles} />;
      case 'admin-users':
        return <UserManagementView departments={departments} />;
      case 'admin-settings':
        return <SettingsAndAuditView mode="settings" samplePresent={samplePresent} />;
      case 'admin-audit':
        return (
          <SettingsAndAuditView
            mode="audit"
            samplePresent={samplePresent}
            auditLogs={auditLogs}
            loadingLogs={auditLoading}
            auditWindow={auditWindow}
          />
        );
      case 'help':
        return <HelpGuideView />;
      case 'stock-in':
        return (
          <StockInView
            items={items}
            movements={movements}
            purchaseOrders={purchaseOrders}
            loading={dataLoading}
            movementsWindow={movementsWindow}
            onAddNewItem={() => {
              setEditingItem(null);
              setItemModalOpen(true);
            }}
            onViewItem={(id) => navigate('inventory-detail', id)}
          />
        );
      case 'stock-out':
        return (
          <StockOutView
            items={items}
            departments={departments}
            movements={movements}
            approvedRequests={approvedIssuableRequests}
            notifications={notifications}
            loading={dataLoading}
            movementsWindow={movementsWindow}
            onViewItem={(id) => navigate('inventory-detail', id)}
          />
        );
      case 'requests':
        return (
          <StockRequestsView
            items={items}
            requests={requests}
            registeredUsers={userDirectory}
            notifications={notifications}
            loading={dataLoading}
            requestsWindow={requestsWindow}
            onViewItem={(id) => navigate('inventory-detail', id)}
          />
        );
      case 'suppliers':
        return (
          <SuppliersAndPOView
            items={items}
            suppliers={suppliers}
            purchaseOrders={purchaseOrders}
            loading={dataLoading}
            poWindow={poWindow}
            onViewItem={(id) => navigate('inventory-detail', id)}
          />
        );
      case 'stock-count':
        return (
          <StockCountAndTransferView
            items={items}
            locations={locations}
            stockCounts={stockCounts}
            movements={movements}
            loading={dataLoading}
            movementsWindow={movementsWindow}
            onViewItem={(id) => navigate('inventory-detail', id)}
          />
        );
      case 'reports':
        return (
          <ReportsView
            items={items}
            movements={movements}
            categories={categories}
            departments={departments}
            locations={locations}
            purchaseOrders={purchaseOrders}
            requests={requests}
            auditLogs={auditLogs}
            movementsWindow={movementsWindow}
            auditWindow={auditWindow}
            requestsWindow={requestsWindow}
            poWindow={poWindow}
            onViewItem={(id) => navigate('inventory-detail', id)}
          />
        );
    }
  };

  return (
    <AppShell
      currentRoute={currentRoute}
      onNavigate={navigate}
      items={items}
      selectedItemName={selectedItem?.name}
      pendingRequestsCount={pendingRequestsCount}
      notifications={notifications}
      onMarkNotificationRead={handleMarkNotificationRead}
    >
      {activeSectionErrors.length > 0 && !errorsDismissed && (
        <div
          role="alert"
          className="no-print mb-5 flex items-start justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
        >
          <div className="space-y-1">
            <p className="font-semibold">{t('window.partialSyncError')}</p>
            <ul className="list-disc space-y-0.5 ps-4">
              {activeSectionErrors.map(([section, msg]) => (
                <li key={section}>
                  <span className="font-mono font-semibold">{section}</span>: {msg}
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={() => setErrorsDismissed(true)}
            className="shrink-0 font-semibold underline"
          >
            {t('common.dismiss')}
          </button>
        </div>
      )}
      {renderMainContent()}

      <ItemFormModal
        isOpen={itemModalOpen}
        editingItem={editingItem}
        existingItems={items}
        categories={categories}
        units={units}
        locations={locations}
        onClose={() => {
          setItemModalOpen(false);
          setEditingItem(null);
        }}
      />

      <CsvImportModal
        isOpen={csvImportOpen}
        existingItems={items}
        categories={categories}
        units={units}
        locations={locations}
        onClose={() => setCsvImportOpen(false)}
      />

      <ConfirmDialog
        isOpen={Boolean(archiveTarget)}
        title={archiveTarget?.isArchived ? 'Restore Inventory Item' : 'Archive Inventory Item'}
        message={
          archiveTarget?.isArchived
            ? `Restore "${archiveTarget.name}" (${archiveTarget.itemCode}) back to active inventory?`
            : `Archive "${archiveTarget?.name}" (${archiveTarget?.itemCode})? Records are never permanently deleted and full movement history will be preserved.`
        }
        confirmLabel={archiveTarget?.isArchived ? 'Restore Item' : 'Archive Item'}
        variant={archiveTarget?.isArchived ? 'primary' : 'warning'}
        busy={archiving}
        onConfirm={handleConfirmArchive}
        onCancel={() => setArchiveTarget(null)}
      />
    </AppShell>
  );
}

function AppGate() {
  const { firebaseUser, userProfile, authLoading } = useAuth();

  if (authLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F7FB] p-6 dark:bg-slate-950">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#17294B] border-t-transparent dark:border-[#009C91] dark:border-t-transparent" />
        <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">
          Verifying AA. Thoddoo Council credentials...
        </p>
      </div>
    );
  }

  if (!firebaseUser || !userProfile) {
    return <LoginPage />;
  }

  return <AuthenticatedWorkspace />;
}

export default function App() {
  useEffect(() => {
    void testConnection();
  }, []);

  return (
    <ErrorBoundary>
      <ThemeProvider>
        <LanguageProvider>
          <ToastProvider>
            <AuthProvider>
              <AppGate />
            </AuthProvider>
          </ToastProvider>
        </LanguageProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
