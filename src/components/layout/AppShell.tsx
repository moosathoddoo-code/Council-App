import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutDashboard,
  Package,
  PackagePlus,
  PackageMinus,
  ClipboardCheck,
  Truck,
  ClipboardList,
  BarChart3,
  Users,
  Shield,
  Settings,
  FileClock,
  HelpCircle,
  LogOut,
  Search,
  Bell,
  Sun,
  Moon,
  Menu,
  X,
  ChevronDown,
  ChevronRight,
  Clock,
  CheckCheck,
  PanelLeftClose,
  PanelLeftOpen,
  User as UserIcon,
  KeyRound,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Languages,
  Calendar,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import { useTheme } from '@/src/context/ThemeContext';
import { useToast } from '@/src/context/ToastContext';
import { useLanguage } from '@/src/context/LanguageContext';
import { THODDOO_IDENTITY } from '@/src/i18n/translations';
import { CouncilEmblem } from '@/src/components/common/CouncilEmblem';
import { formatDate } from '@/src/utils/dateFormat';
import { DEFAULT_ROLES, normalizeRoleId } from '@/src/config/defaultRoles';
import type { AppNotification, AppRoute, ItemWithCost, ModuleKey } from '@/src/types/inventory';

const APP_VERSION = 'v2.1.0';

interface NavItemConfig {
  route: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  visible: boolean;
  badgeCount?: number;
}

interface NavGroup {
  label: string;
  items: NavItemConfig[];
}

interface AppShellProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute, itemId?: string) => void;
  items: ItemWithCost[];
  selectedItemName?: string;
  pendingRequestsCount?: number;
  notifications: AppNotification[];
  onMarkNotificationRead: (id: string) => void;
  children: React.ReactNode;
}

export function AppShell({
  currentRoute,
  onNavigate,
  items,
  selectedItemName,
  pendingRequestsCount = 0,
  notifications,
  onMarkNotificationRead,
  children,
}: AppShellProps) {
  const {
    userProfile,
    roleDefinition,
    appConfig,
    hasPermission,
    logout,
    changePassword,
    inactivitySecondsLeft,
    staySignedIn,
  } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const { language, toggleLanguage, t } = useLanguage();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  // Change password state
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);

  const cmdInputRef = useRef<HTMLInputElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const canAccess = (mod: ModuleKey, action = 'view') => hasPermission(mod, action);

  // Global Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((open) => !open);
      } else if (e.key === 'Escape') {
        setCmdOpen(false);
        setNotifOpen(false);
        setProfileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (cmdOpen) {
      window.setTimeout(() => cmdInputRef.current?.focus(), 40);
    } else {
      setCmdQuery('');
    }
  }, [cmdOpen]);

  // Close popovers on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const navGroups: NavGroup[] = useMemo(
    () => [
      {
        label: t('nav.group.overview'),
        items: [
          {
            route: 'dashboard',
            label: t('nav.dashboard'),
            icon: LayoutDashboard,
            visible: canAccess('dashboard'),
          },
        ],
      },
      {
        label: t('nav.group.inventory'),
        items: [
          {
            route: 'inventory',
            label: t('nav.inventory'),
            icon: Package,
            visible: canAccess('inventory'),
          },
          {
            route: 'stock-in',
            label: t('nav.stockIn'),
            icon: PackagePlus,
            visible: canAccess('stockIn'),
          },
          {
            route: 'stock-out',
            label: t('nav.stockOut'),
            icon: PackageMinus,
            visible: canAccess('stockOut'),
          },
          {
            route: 'requests',
            label: t('nav.requests'),
            icon: ClipboardList,
            visible: canAccess('requests'),
            badgeCount: pendingRequestsCount,
          },
          {
            route: 'stock-count',
            label: t('nav.stockCount'),
            icon: ClipboardCheck,
            visible: canAccess('stockCount'),
          },
        ],
      },
      {
        label: t('nav.group.procurement'),
        items: [
          {
            route: 'suppliers',
            label: t('nav.suppliers'),
            icon: Truck,
            visible: canAccess('suppliers'),
          },
        ],
      },
      {
        label: t('nav.group.reports'),
        items: [
          {
            route: 'reports',
            label: t('nav.reports'),
            icon: BarChart3,
            visible: canAccess('reports'),
          },
        ],
      },
      {
        label: t('nav.group.administration'),
        items: [
          {
            route: 'admin-users',
            label: t('nav.users'),
            icon: Users,
            visible: canAccess('administration', 'manageUsers'),
          },
          {
            route: 'admin-roles',
            label: t('nav.permissions'),
            icon: Shield,
            visible: canAccess('administration', 'manageRoles'),
          },
          {
            route: 'admin-settings',
            label: t('nav.settings'),
            icon: Settings,
            visible: canAccess('administration', 'manageSettings'),
          },
          {
            route: 'admin-audit',
            label: t('nav.auditLog'),
            icon: FileClock,
            visible: canAccess('administration', 'viewAuditLogs'),
          },
        ],
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [userProfile, roleDefinition, pendingRequestsCount, language]
  );

  const visibleNavItems = useMemo(
    () => navGroups.flatMap((g) => g.items.filter((i) => i.visible)),
    [navGroups]
  );

  const cmdNavResults = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return visibleNavItems.slice(0, 6);
    return visibleNavItems.filter((item) => item.label.toLowerCase().includes(q));
  }, [cmdQuery, visibleNavItems]);

  const cmdItemResults = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    const active = items.filter((it) => !it.isArchived);
    if (!q) return active.slice(0, 5);
    return active
      .filter(
        (it) =>
          it.name.toLowerCase().includes(q) ||
          it.itemCode.toLowerCase().includes(q) ||
          it.categoryName.toLowerCase().includes(q) ||
          it.locationName.toLowerCase().includes(q) ||
          (it.poNumber || '').toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [cmdQuery, items]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const routeMeta = useMemo(() => {
    const home = t('common.home');
    const map: Record<AppRoute, { title: string; crumbs: string[] }> = {
      dashboard: { title: t('nav.dashboard'), crumbs: [home, t('nav.dashboard')] },
      inventory: { title: t('nav.inventory'), crumbs: [home, t('nav.group.inventory'), t('nav.inventory')] },
      'inventory-detail': {
        title: selectedItemName || t('nav.itemDetails'),
        crumbs: [home, t('nav.inventory'), selectedItemName || t('nav.itemDetails')],
      },
      'stock-in': { title: t('nav.stockIn'), crumbs: [home, t('nav.group.inventory'), t('nav.stockIn')] },
      'stock-out': { title: t('nav.stockOut'), crumbs: [home, t('nav.group.inventory'), t('nav.stockOut')] },
      requests: { title: t('nav.requests'), crumbs: [home, t('nav.group.inventory'), t('nav.requests')] },
      suppliers: { title: t('nav.suppliers'), crumbs: [home, t('nav.group.procurement'), t('nav.suppliers')] },
      'stock-count': { title: t('nav.stockCount'), crumbs: [home, t('nav.group.inventory'), t('nav.stockCount')] },
      reports: { title: t('nav.reports'), crumbs: [home, t('nav.group.reports'), t('nav.reports')] },
      'admin-users': { title: t('nav.users'), crumbs: [home, t('nav.group.administration'), t('nav.users')] },
      'admin-roles': { title: t('nav.permissions'), crumbs: [home, t('nav.group.administration'), t('nav.permissions')] },
      'admin-settings': { title: t('nav.settings'), crumbs: [home, t('nav.group.administration'), t('nav.settings')] },
      'admin-audit': { title: t('nav.auditLog'), crumbs: [home, t('nav.group.administration'), t('nav.auditLog')] },
      help: { title: t('common.helpGuide'), crumbs: [home, t('common.helpGuide')] },
    };
    return map[currentRoute];
  }, [currentRoute, selectedItemName, t]);

  const roleDisplayName =
    roleDefinition?.name ||
    DEFAULT_ROLES.find((r) => r.id === normalizeRoleId(userProfile?.role))?.name ||
    userProfile?.role ||
    'Staff Member';

  const initials = (userProfile?.fullName || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const displayCouncilName = appConfig.councilName || THODDOO_IDENTITY.englishName;
  const dateFmt = appConfig.dateFormat ?? 'DD MMM YYYY';
  const tz = appConfig.timeZone ?? 'Indian/Maldives';

  const handleSelectNav = (route: AppRoute) => {
    setMobileMenuOpen(false);
    onNavigate(route);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (!currentPwd) {
      setPwdError('Please enter your current password.');
      return;
    }
    if (newPwd.length < 8) {
      setPwdError('New password must be at least 8 characters long.');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdError('New password and confirmation do not match.');
      return;
    }
    setPwdBusy(true);
    try {
      await changePassword(currentPwd, newPwd);
      showToast('Password Updated', 'success', 'Your account password has been changed.');
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      setPasswordModalOpen(false);
    } catch (err) {
      setPwdError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setPwdBusy(false);
    }
  };

  const renderSidebar = (isMobile = false) => {
    const collapsed = !isMobile && sidebarCollapsed;

    return (
      <div className="flex h-full flex-col bg-[#17294B] text-slate-100">
        {/* Top Official Thoddoo Council Brand + Collapse Control */}
        <div
          className={`flex items-center border-b border-white/10 ${
            collapsed ? 'justify-center px-2 py-4' : 'justify-between gap-2 px-4 py-4'
          }`}
        >
          <button
            type="button"
            onClick={() => handleSelectNav(canAccess('dashboard') ? 'dashboard' : 'inventory')}
            title={`${displayCouncilName} — ${THODDOO_IDENTITY.dhivehiName}`}
            className={`flex min-w-0 items-center gap-3 text-start ${
              collapsed ? 'justify-center' : 'flex-1'
            }`}
          >
            <CouncilEmblem
              logoDataUrl={appConfig.logoDataUrl}
              councilName={displayCouncilName}
              size="md"
            />
            {!collapsed && (
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold leading-tight text-white">
                  {displayCouncilName}
                </p>
                <p className="font-thaana mt-0.5 truncate text-[11px] font-medium text-[#5EEAD4]">
                  {THODDOO_IDENTITY.dhivehiName}
                </p>
              </div>
            )}
          </button>

          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10"
            >
              <X className="h-5 w-5" strokeWidth={1.75} />
            </button>
          ) : (
            !collapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title={t('shell.collapseSidebar')}
                aria-label={t('shell.collapseSidebar')}
                className="shrink-0 rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <PanelLeftClose className="h-4 w-4 rtl:rotate-180" strokeWidth={1.75} />
              </button>
            )
          )}
        </div>

        {!isMobile && collapsed && (
          <div className="flex justify-center border-b border-white/10 py-2">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              title={t('shell.expandSidebar')}
              aria-label={t('shell.expandSidebar')}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <PanelLeftOpen className="h-4 w-4 rtl:rotate-180" strokeWidth={1.75} />
            </button>
          </div>
        )}

        {/* Grouped Navigation */}
        <nav
          className={`flex-1 overflow-y-auto py-4 ${collapsed ? 'space-y-3 px-2' : 'space-y-5 px-3'}`}
          aria-label="Primary Sidebar"
        >
          {navGroups.map((group) => {
            const visibleItems = group.items.filter((i) => i.visible);
            if (visibleItems.length === 0) return null;
            return (
              <div key={group.label}>
                {!collapsed ? (
                  <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {group.label}
                  </p>
                ) : (
                  <div className="mx-2 my-1 h-px bg-white/10" />
                )}
                <ul className="mt-1.5 space-y-1">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const active =
                      currentRoute === item.route ||
                      (item.route === 'inventory' && currentRoute === 'inventory-detail');
                    return (
                      <li key={item.route} className="group relative">
                        <button
                          type="button"
                          onClick={() => handleSelectNav(item.route)}
                          title={item.label}
                          className={`relative flex w-full items-center rounded-lg text-start text-sm font-medium ${
                            collapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2.5'
                          } ${
                            active
                              ? 'bg-[#20385F] text-white'
                              : 'text-slate-200 hover:bg-[#20385F]/65 hover:text-white'
                          }`}
                        >
                          {active && (
                            <span
                              aria-hidden="true"
                              className="absolute bottom-1.5 start-0 top-1.5 w-[3px] rounded-e-full bg-[#009C91]"
                            />
                          )}
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-[#009C91]' : 'text-slate-300 group-hover:text-white'
                            }`}
                            strokeWidth={1.75}
                          />
                          {!collapsed && (
                            <span className="flex-1 truncate">{item.label}</span>
                          )}
                          {!collapsed && typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                            <span className="tabular-nums rounded-full bg-[#009C91]/25 px-2 py-0.5 text-[11px] font-semibold text-[#5EEAD4]">
                              {item.badgeCount}
                            </span>
                          )}
                          {collapsed && typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                            <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-[#009C91]" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        {/* Bottom Clean User Card */}
        <div className="border-t border-white/10 p-3">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <div
                title={`${userProfile?.fullName || 'User'} — ${roleDisplayName}`}
                className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#20385F] text-xs font-semibold text-[#5EEAD4] ring-1 ring-white/10"
              >
                {initials}
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                title={t('common.signOut')}
                aria-label={t('common.signOut')}
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#20385F] text-slate-200 hover:bg-white/10 hover:text-white"
              >
                <LogOut className="h-4 w-4 rtl:rotate-180" strokeWidth={1.75} />
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-white/10 bg-[#20385F] p-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#009C91]/20 text-xs font-semibold text-[#5EEAD4]">
                  {initials}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white">
                    {userProfile?.fullName || 'Council Staff'}
                  </p>
                  <p className="truncate text-xs text-slate-300">{roleDisplayName}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-white/10 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5 rtl:rotate-180" strokeWidth={1.75} />
                {t('common.signOut')}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex min-h-screen bg-[#F4F7FB] text-[#263449] dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Fixed Sidebar (272px expanded, 72px collapsed, RTL mirrored with logical start-0) */}
      <aside
        className={`no-print hidden shrink-0 border-e border-slate-200 dark:border-slate-800 lg:fixed lg:inset-y-0 lg:start-0 lg:block ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[272px]'
        }`}
      >
        {renderSidebar(false)}
      </aside>

      {/* Mobile Slide-In Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[1px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[272px] max-w-[85vw] shadow-2xl">
            {renderSidebar(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={`flex min-w-0 flex-1 flex-col ${
          sidebarCollapsed ? 'lg:ps-[72px]' : 'lg:ps-[272px]'
        }`}
      >
        {/* Fixed White Top Bar with Thin Bottom Border */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 dark:border-slate-800 dark:bg-slate-900 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-5 w-5" strokeWidth={1.75} />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-semibold leading-tight text-[#17294B] dark:text-slate-100 sm:text-xl sm:leading-7">
                {routeMeta.title}
              </h1>
              <nav
                aria-label="Breadcrumb"
                className="hidden items-center gap-1 text-xs text-[#718096] dark:text-slate-400 sm:flex"
              >
                {routeMeta.crumbs.map((crumb, idx) => (
                  <React.Fragment key={`${crumb}-${idx}`}>
                    {idx > 0 && (
                      <ChevronRight
                        className="h-3 w-3 text-slate-400 rtl:rotate-180"
                        strokeWidth={1.75}
                      />
                    )}
                    <span
                      className={
                        idx === routeMeta.crumbs.length - 1
                          ? 'max-w-[200px] truncate font-medium text-[#263449] dark:text-slate-200'
                          : 'truncate'
                      }
                    >
                      {crumb}
                    </span>
                  </React.Fragment>
                ))}
              </nav>
            </div>
          </div>

          {/* Command-Palette Global Search Trigger */}
          <div className="hidden flex-1 justify-center lg:flex">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex w-full max-w-md items-center justify-between gap-3 rounded-lg border border-slate-200 bg-[#F4F7FB] px-3.5 py-2 text-start text-xs text-[#718096] hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-400 dark:hover:border-slate-600"
            >
              <span className="flex items-center gap-2 truncate">
                <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.75} />
                <span className="truncate">{t('shell.searchPlaceholder')}</span>
              </span>
              <kbd className="ltr-preserve shrink-0 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-[#718096] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                Ctrl+K
              </kbd>
            </button>
          </div>

          {/* Right Action Controls */}
          <div className="flex shrink-0 items-center gap-2">
            {/* Current Date (Maldives Time) */}
            <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-[#F4F7FB] px-2.5 py-1.5 text-xs font-medium text-[#263449] dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-300 xl:flex">
              <Calendar className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
              <span className="ltr-preserve tabular-nums">
                {formatDate(new Date(), dateFmt, tz)}
              </span>
            </div>

            {/* Mobile search trigger */}
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              aria-label="Open command search"
              className="rounded-lg border border-slate-200 p-2 text-[#263449] hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Search className="h-4 w-4" strokeWidth={1.75} />
            </button>

            {/* English / Dhivehi Language Switcher */}
            <button
              type="button"
              onClick={toggleLanguage}
              aria-label={language === 'en' ? 'Switch to Dhivehi' : 'Switch to English'}
              title={language === 'en' ? 'Switch to Dhivehi (ދިވެހި)' : 'Switch to English'}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17294B] hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Languages className="h-3.5 w-3.5 text-[#009C91]" strokeWidth={1.75} />
              <span className={language === 'en' ? 'font-thaana' : ''}>
                {language === 'en' ? 'ދިވެހި' : 'EN'}
              </span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? t('common.lightMode') : t('common.darkMode')}
              className="rounded-lg border border-slate-200 p-2 text-[#263449] hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" strokeWidth={1.75} />
              ) : (
                <Moon className="h-4 w-4" strokeWidth={1.75} />
              )}
            </button>

            {/* Notifications Bell */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileMenuOpen(false);
                }}
                aria-label={t('shell.notifications')}
                className="relative rounded-lg border border-slate-200 p-2 text-[#263449] hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" strokeWidth={1.75} />
                {unreadCount > 0 && (
                  <span className="tabular-nums absolute -end-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute end-0 top-full z-40 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 dark:border-slate-800">
                    <span className="text-xs font-semibold text-[#17294B] dark:text-slate-100">
                      {t('shell.notifications')}
                    </span>
                    <span className="tabular-nums rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-[#718096] dark:bg-slate-800 dark:text-slate-300">
                      {unreadCount} {t('shell.unread')}
                    </span>
                  </div>
                  <div className="max-h-72 overflow-y-auto py-1">
                    {notifications.length === 0 ? (
                      <p className="px-3 py-6 text-center text-xs text-[#718096]">
                        {t('shell.noNotifications')}
                      </p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <div
                          key={n.id}
                          className={`rounded-lg px-3 py-2.5 text-xs ${
                            n.isRead
                              ? 'opacity-70 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                              : 'bg-teal-50/60 hover:bg-teal-50 dark:bg-teal-950/30 dark:hover:bg-teal-950/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold text-[#17294B] dark:text-slate-100">
                              {n.title}
                            </p>
                            {!n.isRead && (
                              <button
                                type="button"
                                onClick={() => onMarkNotificationRead(n.id)}
                                title={t('shell.markRead')}
                                className="rounded p-0.5 text-[#009C91] hover:bg-teal-100 dark:text-teal-400"
                              >
                                <CheckCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                              </button>
                            )}
                          </div>
                          <p className="mt-0.5 leading-relaxed text-[#263449] dark:text-slate-400">
                            {n.message}
                          </p>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#718096]">
                            <span className="ltr-preserve">{formatDate(n.createdAt, dateFmt, tz)}</span>
                            {n.linkModule &&
                              (n.linkModule !== 'admin-users' ||
                                canAccess('administration', 'manageUsers')) &&
                              (n.linkModule !== 'dashboard' || canAccess('dashboard')) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setNotifOpen(false);
                                    onNavigate(n.linkModule as AppRoute);
                                  }}
                                  className="font-medium text-[#009C91] hover:underline"
                                >
                                  {t('common.open')}
                                </button>
                              )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Profile Dropdown */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileMenuOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-start text-xs hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[#17294B] text-[11px] font-semibold text-white">
                  {initials}
                </div>
                <div className="hidden text-start sm:block">
                  <p className="max-w-28 truncate font-semibold text-[#17294B] dark:text-slate-100">
                    {userProfile?.fullName}
                  </p>
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" strokeWidth={1.75} />
              </button>

              {profileMenuOpen && (
                <div className="absolute end-0 top-full z-40 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                  <div className="border-b border-slate-100 px-3 py-2.5 dark:border-slate-800">
                    <p className="truncate text-sm font-semibold text-[#17294B] dark:text-slate-100">
                      {userProfile?.fullName}
                    </p>
                    <p className="ltr-preserve truncate text-xs text-[#718096] dark:text-slate-400">
                      {userProfile?.email}
                    </p>
                    <p className="mt-1 truncate text-xs font-medium text-[#009C91]">
                      {roleDisplayName}
                    </p>
                  </div>
                  <div className="mt-1.5 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setProfileModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#263449] hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <UserIcon className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
                      {t('common.myProfile')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setPwdError(null);
                        setPasswordModalOpen(true);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#263449] hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <KeyRound className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
                      {t('common.changePassword')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate('help');
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#263449] hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <HelpCircle className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
                      {t('common.helpGuide')}
                    </button>
                    <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        void logout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                    >
                      <LogOut className="h-4 w-4 rtl:rotate-180" strokeWidth={1.75} />
                      {t('common.signOut')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6">{children}</main>

        {/* Official Thoddoo Council Footer */}
        <footer className="no-print border-t border-slate-200 bg-white px-6 py-3 text-xs text-[#718096] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          <div className="flex flex-col items-start justify-between gap-1 sm:flex-row sm:items-center">
            <span className="truncate font-medium text-[#263449] dark:text-slate-300">
              {displayCouncilName} · {THODDOO_IDENTITY.dhivehiName}
            </span>
            <span className="ltr-preserve tabular-nums text-[#718096] dark:text-slate-400">
              {THODDOO_IDENTITY.website} · {APP_VERSION}
            </span>
          </div>
        </footer>
      </div>

      {/* Command-Palette Global Search Modal (Ctrl+K) */}
      {cmdOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Global Command Search"
          className="no-print fixed inset-0 z-50 flex items-start justify-center bg-slate-950/55 p-4 pt-16 backdrop-blur-[1px] sm:pt-24"
        >
          <div
            className="fixed inset-0"
            aria-hidden="true"
            onClick={() => setCmdOpen(false)}
          />
          <div className="relative z-10 w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
            <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <Search className="h-4 w-4 shrink-0 text-slate-400" strokeWidth={1.75} />
              <input
                ref={cmdInputRef}
                type="text"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
                placeholder={t('shell.cmdPlaceholder')}
                className="w-full bg-transparent text-sm text-[#263449] placeholder:text-slate-400 focus:outline-none dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setCmdOpen(false)}
                className="ltr-preserve rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[11px] text-[#718096] hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400"
              >
                ESC
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto p-2">
              {cmdNavResults.length > 0 && (
                <div className="mb-2">
                  <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    {t('shell.cmdNavTitle')}
                  </p>
                  <div className="mt-1 space-y-0.5">
                    {cmdNavResults.map((nav) => {
                      const Icon = nav.icon;
                      return (
                        <button
                          key={nav.route}
                          type="button"
                          onClick={() => {
                            setCmdOpen(false);
                            onNavigate(nav.route);
                          }}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-start text-xs font-medium text-[#263449] hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          <span className="flex items-center gap-2.5">
                            <Icon className="h-4 w-4 text-slate-400" strokeWidth={1.75} />
                            {nav.label}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 text-slate-400 rtl:rotate-180" strokeWidth={1.75} />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <p className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {t('shell.cmdItemsTitle')}
                </p>
                {cmdItemResults.length === 0 ? (
                  <p className="px-3 py-4 text-center text-xs text-[#718096]">
                    {t('shell.cmdNoItems')}
                  </p>
                ) : (
                  <div className="mt-1 space-y-0.5">
                    {cmdItemResults.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setCmdOpen(false);
                          onNavigate('inventory-detail', item.id);
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-start text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[#17294B] dark:text-slate-100">
                            {item.name}
                          </p>
                          <p className="truncate text-[11px] text-[#718096] dark:text-slate-400">
                            <span className="ltr-preserve font-mono">{item.itemCode}</span> · {item.categoryName} · {item.locationName}
                          </p>
                        </div>
                        <span className="ltr-preserve tabular-nums shrink-0 font-mono text-xs font-semibold text-[#009C91]">
                          {item.currentQty} {item.unitName}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* My Profile Modal */}
      {profileModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('common.myProfile')}
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#17294B] text-sm font-semibold text-white">
                  {initials}
                </div>
                <div>
                  <h2 className="text-base font-semibold text-[#17294B] dark:text-slate-100">
                    {t('common.myProfile')}
                  </h2>
                  <p className="text-xs text-[#718096] dark:text-slate-400">
                    {displayCouncilName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                aria-label="Close profile dialog"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <dl className="mt-5 grid grid-cols-1 gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium text-[#718096] dark:text-slate-400">Full Name</dt>
                <dd className="mt-0.5 font-medium text-[#17294B] dark:text-slate-100">
                  {userProfile?.fullName || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#718096] dark:text-slate-400">Assigned Role</dt>
                <dd className="mt-0.5 font-medium text-[#009C91]">{roleDisplayName}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium text-[#718096] dark:text-slate-400">Official Email</dt>
                <dd className="ltr-preserve mt-0.5 font-mono text-xs text-[#263449] dark:text-slate-100">
                  {userProfile?.email || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#718096] dark:text-slate-400">Department</dt>
                <dd className="mt-0.5 text-[#263449] dark:text-slate-100">
                  {userProfile?.departmentName || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-medium text-[#718096] dark:text-slate-400">Last Sign-In</dt>
                <dd className="ltr-preserve mt-0.5 tabular-nums text-[#263449] dark:text-slate-100">
                  {formatDate(userProfile?.lastLoginAt, dateFmt, tz)}
                </dd>
              </div>
            </dl>

            <div className="mt-6 flex justify-end border-t border-slate-200 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                className="rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F]"
              >
                {t('common.done')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {passwordModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('common.changePassword')}
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <h2 className="text-base font-semibold text-[#17294B] dark:text-slate-100">
                  {t('common.changePassword')}
                </h2>
                <p className="ltr-preserve mt-0.5 text-xs text-[#718096] dark:text-slate-400">
                  {userProfile?.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                aria-label="Close change password dialog"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-4">
              {pwdError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                  <p>{pwdError}</p>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#263449] dark:text-slate-300">
                  Current Password
                </label>
                <input
                  type="password"
                  required
                  dir="ltr"
                  value={currentPwd}
                  onChange={(e) => setCurrentPwd(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#263449] focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#263449] dark:text-slate-300">
                  New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  dir="ltr"
                  value={newPwd}
                  onChange={(e) => setNewPwd(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#263449] focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                <p className="mt-1 text-xs text-[#718096]">Minimum 8 characters.</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#263449] dark:text-slate-300">
                  Confirm New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  dir="ltr"
                  value={confirmPwd}
                  onChange={(e) => setConfirmPwd(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-[#263449] focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-[#263449] hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={pwdBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  {pwdBusy ? t('common.processing') : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 30-Minute Inactivity Warning Modal */}
      {inactivitySecondsLeft !== null && (
        <div
          role="dialog"
          aria-modal="true"
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3 text-amber-600 dark:text-amber-400">
              <Clock className="h-5 w-5" strokeWidth={1.75} />
              <h2 className="text-base font-semibold text-[#17294B] dark:text-slate-100">
                {t('shell.sessionExpiring')}
              </h2>
            </div>
            <p className="mt-2 text-sm text-[#263449] dark:text-slate-400">
              For security, you will be automatically signed out in{' '}
              <span className="ltr-preserve tabular-nums font-mono font-bold text-[#17294B] dark:text-slate-100">
                {inactivitySecondsLeft}s
              </span>{' '}
              due to 30 minutes of inactivity.
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-[#263449] hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                {t('shell.signOutNow')}
              </button>
              <button
                type="button"
                onClick={staySignedIn}
                className="rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F]"
              >
                {t('shell.staySignedIn')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
