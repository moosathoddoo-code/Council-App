import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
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
import { ModuleRoadmapView } from '@/src/components/common/ModuleRoadmapView';
import { StockInView } from '@/src/components/stock/StockInView';
import { StockOutView } from '@/src/components/stock/StockOutView';
import { StockRequestsView } from '@/src/components/requests/StockRequestsView';
import { ReportsView } from '@/src/components/reports/ReportsView';
import type {
  AppNotification,
  AppRoute,
  InventoryItem,
  ItemCost,
  ItemWithCost,
  MasterLookup,
  RoleDefinition,
  StockMovement,
  StockRequest,
  UserDirectoryEntry,
} from '@/src/types/inventory';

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
  const { showToast } = useToast();

  const initial = parseHashRoute();
  const [currentRoute, setCurrentRoute] = useState<AppRoute>(initial.route);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(initial.itemId);

  // Firestore synchronized collections
  const [roles, setRoles] = useState<RoleDefinition[]>([]);
  const [categories, setCategories] = useState<MasterLookup[]>([]);
  const [units, setUnits] = useState<MasterLookup[]>([]);
  const [departments, setDepartments] = useState<MasterLookup[]>([]);
  const [locations, setLocations] = useState<MasterLookup[]>([]);
  const [rawItems, setRawItems] = useState<InventoryItem[]>([]);
  const [costMap, setCostMap] = useState<Record<string, number>>({});
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [requests, setRequests] = useState<StockRequest[]>([]);
  const [userDirectory, setUserDirectory] = useState<UserDirectoryEntry[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  // Inventory modals
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ItemWithCost | null>(null);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<ItemWithCost | null>(null);
  const [archiving, setArchiving] = useState(false);

  const canViewCosts =
    hasPermission('inventory', 'viewCosts') || hasPermission('reports', 'viewFinancial');
  const canSeeCouncilRequests =
    userProfile?.role === 'administrator' ||
    hasPermission('requests', 'viewAll') ||
    hasPermission('requests', 'approve');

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

  // Sync URL hash changes (supports manual URL typing & browser back/forward)
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashRoute();
      setCurrentRoute(parsed.route);
      setSelectedItemId(parsed.itemId);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((route: AppRoute, itemId?: string) => {
    setCurrentRoute(route);
    if (route === 'inventory-detail' && itemId) {
      setSelectedItemId(itemId);
      window.location.hash = `#/inventory/${itemId}`;
    } else {
      setSelectedItemId(null);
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

  // Attach Firestore listeners only when user profile is loaded
  useEffect(() => {
    if (!userProfile) return;
    setDataLoading(true);

    setWorkspaceError(null);
    const unsubs: (() => void)[] = [];

    const reportListenerError = (col: string, err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Firestore listener error on ${col}:`, msg);
      setDataLoading(false);
      setWorkspaceError(`Unable to load ${col}: ${msg}`);
    };

    const listenLookup = (
      col: string,
      setter: React.Dispatch<React.SetStateAction<MasterLookup[]>>
    ) => {
      const q = query(collection(db, col), where('orgId', '==', 'council'));
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            const list = snap.docs.map((d) => d.data() as MasterLookup);
            list.sort((a, b) => a.name.localeCompare(b.name));
            setter(list);
          },
          (err) => reportListenerError(col, err)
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
          setRoles(snap.docs.map((d) => d.data() as RoleDefinition));
        },
        (err) => reportListenerError('roles', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'items'), where('orgId', '==', 'council')),
        (snap) => {
          setRawItems(snap.docs.map((d) => d.data() as InventoryItem));
          setDataLoading(false);
        },
        (err) => reportListenerError('items', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'stockMovements'), where('orgId', '==', 'council')),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as StockMovement);
          list.sort((a, b) => {
            const da = String(a.effectiveDate || '');
            const dbDate = String(b.effectiveDate || '');
            if (da !== dbDate) return dbDate.localeCompare(da);
            const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
            const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
            return tb - ta;
          });
          setMovements(list);
        },
        (err) => reportListenerError('stockMovements', err)
      )
    );

    if (canSeeCouncilRequests) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'stockRequests'), where('orgId', '==', 'council')),
          (snap) => {
            setRequests(snap.docs.map((d) => d.data() as StockRequest));
          },
          (err) => reportListenerError('stockRequests', err)
        )
      );
    } else {
      let byRequester: StockRequest[] = [];
      let byCreator: StockRequest[] = [];
      const syncStaffRequests = () => {
        const merged = new Map<string, StockRequest>();
        byRequester.forEach((r) => merged.set(r.id, r));
        byCreator.forEach((r) => merged.set(r.id, r));
        setRequests(Array.from(merged.values()));
      };
      unsubs.push(
        onSnapshot(
          query(collection(db, 'stockRequests'), where('requestedByUid', '==', userProfile.uid)),
          (snap) => {
            byRequester = snap.docs.map((d) => d.data() as StockRequest);
            syncStaffRequests();
          },
          (err) => reportListenerError('stockRequests', err)
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'stockRequests'), where('createdByUid', '==', userProfile.uid)),
          (snap) => {
            byCreator = snap.docs.map((d) => d.data() as StockRequest);
            syncStaffRequests();
          },
          (err) => reportListenerError('stockRequests', err)
        )
      );
    }

    unsubs.push(
      onSnapshot(
        query(collection(db, 'userDirectory'), where('orgId', '==', 'council')),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as UserDirectoryEntry);
          list.sort((a, b) => a.fullName.localeCompare(b.fullName));
          setUserDirectory(list);
        },
        (err) => reportListenerError('userDirectory', err)
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('orgId', '==', 'council')),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as AppNotification);
          list.sort((a, b) => {
            const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
            const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
            return tb - ta;
          });
          setNotifications(list);
        },
        (err) => reportListenerError('notifications', err)
      )
    );

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [userProfile, canSeeCouncilRequests]);

  // Hydrate confidential unit costs per-item via single-document getDoc (guarded by allow get)
  useEffect(() => {
    if (!userProfile || !canViewCosts || rawItems.length === 0) {
      setCostMap({});
      return;
    }
    let cancelled = false;
    void (async () => {
      const entries = await Promise.all(
        rawItems.map(async (item) => {
          try {
            const snap = await getDoc(doc(db, 'itemCosts', item.id));
            if (snap.exists()) {
              const data = snap.data() as ItemCost;
              return [item.id, data.unitCost] as const;
            }
          } catch {
            // Skip items whose cost record is unavailable or restricted
          }
          return null;
        })
      );
      if (cancelled) return;
      const map: Record<string, number> = {};
      entries.forEach((pair) => {
        if (pair) map[pair[0]] = pair[1];
      });
      setCostMap(map);
    })();
    return () => {
      cancelled = true;
    };
  }, [userProfile, canViewCosts, rawItems]);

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
      requests.filter((r) => r.status !== 'completed' && r.status !== 'rejected').length,
    [requests]
  );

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
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#0F2A4A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163861]"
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
        return <SettingsAndAuditView mode="audit" samplePresent={samplePresent} />;
      case 'help':
        return <HelpGuideView />;
      case 'stock-in':
        return (
          <StockInView
            items={items}
            movements={movements}
            loading={dataLoading}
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
            loading={dataLoading}
            onViewItem={(id) => navigate('inventory-detail', id)}
          />
        );
      case 'requests':
        return (
          <StockRequestsView
            items={items}
            requests={requests}
            registeredUsers={userDirectory}
            loading={dataLoading}
            onViewItem={(id) => navigate('inventory-detail', id)}
          />
        );
      case 'suppliers':
        return (
          <ModuleRoadmapView
            title="Purchase Orders & Suppliers"
            description="Manage approved council vendors, issue purchase orders, and auto-suggest reorders for low-stock items."
            plannedFeatures={[
              'Supplier directory with contact records and order history',
              'Purchase Order lifecycle (Draft, Approved, Ordered, Received)',
              'Automatic reorder suggestions based on item reorder thresholds',
            ]}
            onNavigate={navigate}
          />
        );
      case 'stock-count':
        return (
          <ModuleRoadmapView
            title="Physical Stock Count & Adjustments"
            description="Conduct scheduled storeroom stocktakes comparing expected vs counted quantities with audited variance approvals."
            plannedFeatures={[
              'Expected vs counted variance highlighting',
              'Reason-coded adjustments for damage, loss, or expiry',
              'Mandatory approval workflow and immutable movement entries',
            ]}
            onNavigate={navigate}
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
      {workspaceError && (
        <div
          role="alert"
          className="no-print mb-5 flex items-center justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200"
        >
          <span>{workspaceError}</span>
          <button
            type="button"
            onClick={() => setWorkspaceError(null)}
            className="shrink-0 font-semibold underline"
          >
            Dismiss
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
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F5F7FA] p-6 dark:bg-slate-950">
        <div className="h-9 w-9 animate-spin rounded-full border-2 border-[#0F2A4A] border-t-transparent dark:border-[#0F9D8A] dark:border-t-transparent" />
        <p className="mt-3 text-xs font-medium text-slate-500 dark:text-slate-400">
          Verifying council credentials...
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
        <ToastProvider>
          <AuthProvider>
            <AppGate />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
