import React, { useMemo, useState } from 'react';
import {
  UserPlus,
  KeyRound,
  UserX,
  UserCheck,
  CheckCircle2,
  AlertCircle,
  Pencil,
  ShieldCheck,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  createSecondaryUserAccount,
  handleFirestoreError,
  OperationType,
} from '@/src/firebase/client';
import { recordAuditLog } from '@/src/firebase/seedService';
import { DEFAULT_ROLES, normalizeRoleId } from '@/src/config/defaultRoles';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import { ConfirmDialog } from '@/src/components/common/ConfirmDialog';
import { DataTableToolbar, type TableColumnOption } from '@/src/components/common/DataTableToolbar';
import { PaginationBar } from '@/src/components/common/PaginationBar';
import { RowActionMenu, type RowActionItem } from '@/src/components/common/RowActionMenu';
import { SideDrawer } from '@/src/components/common/SideDrawer';
import { StatusPill } from '@/src/components/common/StatusBadge';
import { exportRowsToFile, formatDate } from '@/src/utils/dateFormat';
import type { MasterLookup, RoleId, UserProfile } from '@/src/types/inventory';

interface UserManagementViewProps {
  departments: MasterLookup[];
}

export function UserManagementView({ departments }: UserManagementViewProps) {
  const { userProfile, appConfig, sendPasswordReset, hasPermission } = useAuth();
  const { showToast } = useToast();

  const canManageUsers =
    userProfile?.role === 'administrator' || hasPermission('administration', 'manageUsers');
  const dateFmt = appConfig.dateFormat ?? 'DD MMM YYYY';
  const tz = appConfig.timeZone ?? 'Indian/Maldives';

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>({
    name: true,
    email: true,
    role: true,
    department: true,
    status: true,
    lastLogin: true,
  });

  // Create / Edit User side drawer
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserProfile | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<RoleId>('admin_officer');
  const [departmentId, setDepartmentId] = useState('');
  const [savingUser, setSavingUser] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Status toggle confirmation
  const [statusTarget, setStatusTarget] = useState<UserProfile | null>(null);
  const [togglingStatus, setTogglingStatus] = useState(false);

  // Real-time collection listener on `users` for authorized administrators (replaces N+1 getDoc reads)
  React.useEffect(() => {
    if (!canManageUsers) {
      setUsers([]);
      setLoadingUsers(false);
      return;
    }
    const q = query(collection(db, 'users'), where('orgId', '==', 'council'));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const profiles = snap.docs.map((d) => d.data() as UserProfile);
        profiles.sort((a, b) => a.fullName.localeCompare(b.fullName));
        setUsers(profiles);
        setLoadingUsers(false);
      },
      (err) => {
        console.error('Error loading staff accounts:', err);
        setLoadingUsers(false);
      }
    );
    return () => unsub();
  }, [canManageUsers]);

  const activeCount = useMemo(() => users.filter((u) => u.status === 'active').length, [users]);
  const inactiveCount = useMemo(() => users.filter((u) => u.status !== 'active').length, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter === 'active' && u.status !== 'active') return false;
      if (statusFilter === 'inactive' && u.status === 'active') return false;
      if (!q) return true;
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.departmentName.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
      );
    });
  }, [users, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredUsers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedUsers = useMemo(
    () => filteredUsers.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredUsers, safePage, pageSize]
  );

  const columns: TableColumnOption[] = [
    { key: 'name', label: 'Full Name', visible: visibleColumns.name },
    { key: 'email', label: 'Email', visible: visibleColumns.email },
    { key: 'role', label: 'Assigned Role', visible: visibleColumns.role },
    { key: 'department', label: 'Department', visible: visibleColumns.department },
    { key: 'status', label: 'Status', visible: visibleColumns.status },
    { key: 'lastLogin', label: 'Last Login', visible: visibleColumns.lastLogin },
  ];

  const handleToggleColumn = (key: string) => {
    setVisibleColumns((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const openCreateModal = () => {
    setEditingUser(null);
    setFullName('');
    setEmail('');
    setPassword('');
    setRole('admin_officer');
    setDepartmentId(departments[0]?.id || 'dept_admin');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (u: UserProfile) => {
    setEditingUser(u);
    setFullName(u.fullName);
    setEmail(u.email);
    setPassword('');
    setRole(normalizeRoleId(u.role));
    setDepartmentId(u.departmentId);
    setFormError(null);
    setModalOpen(true);
  };

  const isEditingSelf = Boolean(editingUser && editingUser.uid === userProfile?.uid);

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !canManageUsers) return;
    setFormError(null);

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const dept = departments.find((d) => d.id === departmentId) ?? departments[0];

    if (cleanName.length < 2) {
      setFormError('Full name must be at least 2 characters.');
      return;
    }

    if (editingUser && isEditingSelf && role !== editingUser.role) {
      setFormError('Administrators cannot downgrade or change their own role.');
      return;
    }

    setSavingUser(true);
    try {
      if (editingUser) {
        const effectiveRole = isEditingSelf ? editingUser.role : role;
        const batch = writeBatch(db);
        const now = serverTimestamp();
        batch.update(doc(db, 'users', editingUser.uid), {
          fullName: cleanName,
          role: effectiveRole,
          departmentId: dept?.id || editingUser.departmentId,
          departmentName: dept?.name || editingUser.departmentName,
          updatedAt: now,
        });
        batch.update(doc(db, 'userDirectory', editingUser.uid), {
          fullName: cleanName,
          role: effectiveRole,
          departmentId: dept?.id || editingUser.departmentId,
          departmentName: dept?.name || editingUser.departmentName,
          updatedAt: now,
        });
        await batch.commit();

        await recordAuditLog({
          action: 'USER_UPDATED',
          module: 'administration',
          targetId: editingUser.uid,
          targetLabel: cleanName,
          previousValues: JSON.stringify({
            role: editingUser.role,
            dept: editingUser.departmentName,
          }).slice(0, 500),
          newValues: JSON.stringify({
            role: effectiveRole,
            dept: dept?.name || editingUser.departmentName,
          }).slice(0, 500),
          details: `Updated user ${cleanName} (${effectiveRole}, ${dept?.name}).`,
          actorUid: userProfile.uid,
          actorName: userProfile.fullName,
          actorRole: userProfile.role,
        });
        showToast('User updated', 'success', `${cleanName} saved.`);
        setModalOpen(false);
      } else {
        if (!cleanEmail.includes('@')) {
          setFormError('Please enter a valid email address.');
          setSavingUser(false);
          return;
        }
        if (password.length < 8) {
          setFormError('Initial password must be at least 8 characters.');
          setSavingUser(false);
          return;
        }

        const newUid = await createSecondaryUserAccount(cleanEmail, password);
        const batch = writeBatch(db);
        const now = serverTimestamp();

        batch.set(doc(db, 'users', newUid), {
          uid: newUid,
          email: cleanEmail,
          fullName: cleanName,
          role,
          departmentId: dept?.id || 'dept_admin',
          departmentName: dept?.name || 'Admin',
          status: 'active',
          isSample: false,
          orgId: 'council',
          createdAt: now,
          updatedAt: now,
        });

        batch.set(doc(db, 'userDirectory', newUid), {
          uid: newUid,
          fullName: cleanName,
          role,
          departmentId: dept?.id || 'dept_admin',
          departmentName: dept?.name || 'Admin',
          status: 'active',
          isSample: false,
          orgId: 'council',
          updatedAt: now,
        });

        await batch.commit();
        await recordAuditLog({
          action: 'USER_CREATED',
          module: 'administration',
          targetId: newUid,
          targetLabel: cleanName,
          newValues: JSON.stringify({ email: cleanEmail, role, dept: dept?.name }).slice(0, 500),
          details: `Provisioned staff account ${cleanEmail} with role ${role}.`,
          actorUid: userProfile.uid,
          actorName: userProfile.fullName,
          actorRole: userProfile.role,
        });

        showToast('User account created', 'success', `${cleanName} can now sign in.`);
        setModalOpen(false);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save user.');
    } finally {
      setSavingUser(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!statusTarget || !userProfile || statusTarget.uid === userProfile.uid) return;
    setTogglingStatus(true);
    const nextStatus = statusTarget.status === 'active' ? 'inactive' : 'active';
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      batch.update(doc(db, 'users', statusTarget.uid), {
        status: nextStatus,
        updatedAt: now,
      });
      batch.update(doc(db, 'userDirectory', statusTarget.uid), {
        status: nextStatus,
        updatedAt: now,
      });
      await batch.commit();

      await recordAuditLog({
        action: nextStatus === 'inactive' ? 'USER_DEACTIVATED' : 'USER_REACTIVATED',
        module: 'administration',
        targetId: statusTarget.uid,
        targetLabel: statusTarget.fullName,
        previousValues: JSON.stringify({ status: statusTarget.status }),
        newValues: JSON.stringify({ status: nextStatus }),
        details: `${nextStatus === 'inactive' ? 'Deactivated' : 'Reactivated'} account for ${statusTarget.fullName}.`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        nextStatus === 'inactive' ? 'User deactivated' : 'User reactivated',
        'info',
        statusTarget.fullName
      );
      setStatusTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${statusTarget.uid}`);
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleResetPassword = async (u: UserProfile) => {
    try {
      await sendPasswordReset(u.email);
      if (userProfile) {
        await recordAuditLog({
          action: 'PASSWORD_RESET_SENT',
          module: 'administration',
          targetId: u.uid,
          targetLabel: u.fullName,
          details: `Sent password reset email to ${u.email}.`,
          actorUid: userProfile.uid,
          actorName: userProfile.fullName,
          actorRole: userProfile.role,
        });
      }
      showToast('Reset email dispatched', 'success', `Sent to ${u.email}`);
    } catch (err) {
      showToast(
        'Reset failed',
        'error',
        err instanceof Error ? err.message : 'Unable to send reset link.'
      );
    }
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    const rows = filteredUsers.map((u) => {
      const normalizedRole = normalizeRoleId(u.role);
      const roleLabel = DEFAULT_ROLES.find((r) => r.id === normalizedRole)?.name || u.role;
      return {
        'Full Name': u.fullName,
        Email: u.email,
        Role: roleLabel,
        Department: u.departmentName,
        Status: u.status === 'active' ? 'Active' : 'Inactive',
        'Last Login': formatDate(u.lastLoginAt, dateFmt, tz),
      };
    });
    exportRowsToFile(rows, 'Staff Accounts', 'council-staff-accounts', format, appConfig.councilName);
    showToast(`Exported ${format.toUpperCase()}`, 'success', `${rows.length} staff records exported.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 text-xs text-slate-700 dark:border-teal-900/60 dark:bg-teal-950/35 dark:text-slate-300">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#009C91]" strokeWidth={1.75} />
        <p>
          <strong>Role &amp; Claim Governance:</strong> When Cloud Functions are deployed, role and deactivation changes automatically update Firebase Auth Custom Claims and revoke active refresh tokens immediately. Self-role modification and permanent deletion are disabled.
        </p>
      </div>

      {/* Staff Accounts Card */}
      <section className="erp-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-6 py-5 dark:border-slate-800">
          <div>
            <h2 className="erp-section-title">
              Council Staff Accounts (<span className="tabular-nums">{users.length}</span>)
            </h2>
            <p className="erp-caption mt-0.5">
              Provision accounts, assign departments &amp; roles, deactivate access, or send password resets.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F]"
          >
            <UserPlus className="h-4 w-4" strokeWidth={1.75} />
            Add Staff Account
          </button>
        </div>

        <DataTableToolbar
          searchValue={search}
          onSearchChange={(val) => {
            setSearch(val);
            setPage(1);
          }}
          searchPlaceholder="Search staff name, email, department, or role..."
          filterChips={[
            { id: 'all', label: 'All Accounts', count: users.length },
            { id: 'active', label: 'Active', count: activeCount },
            { id: 'inactive', label: 'Inactive', count: inactiveCount },
          ]}
          activeFilter={statusFilter}
          onFilterChange={(id) => {
            setStatusFilter(id as 'all' | 'active' | 'inactive');
            setPage(1);
          }}
          columns={columns}
          onToggleColumn={handleToggleColumn}
          onExport={handleExport}
        />

        {loadingUsers ? (
          <div className="space-y-2.5 p-6">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
        ) : paginatedUsers.length === 0 ? (
          <p className="py-14 text-center text-sm text-slate-500 dark:text-slate-400">
            No staff accounts match your current filters.
          </p>
        ) : (
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                <tr>
                  {visibleColumns.name && <th className="px-6 py-3">Full Name</th>}
                  {visibleColumns.email && <th className="px-4 py-3">Email</th>}
                  {visibleColumns.role && <th className="px-4 py-3">Role</th>}
                  {visibleColumns.department && <th className="px-4 py-3">Department</th>}
                  {visibleColumns.status && <th className="px-4 py-3">Status</th>}
                  {visibleColumns.lastLogin && <th className="px-4 py-3">Last Login</th>}
                  <th className="px-6 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {paginatedUsers.map((u) => {
                  const normalizedRole = normalizeRoleId(u.role);
                  const roleLabel =
                    DEFAULT_ROLES.find((r) => r.id === normalizedRole)?.name || u.role;
                  const isSelf = u.uid === userProfile?.uid;

                  const rowActions: RowActionItem[] = [
                    {
                      label: 'Edit Account & Role',
                      icon: <Pencil className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      onClick: () => openEditModal(u),
                    },
                    {
                      label: 'Send Password Reset',
                      icon: <KeyRound className="h-3.5 w-3.5" strokeWidth={1.75} />,
                      onClick: () => void handleResetPassword(u),
                    },
                    {
                      label: u.status === 'active' ? 'Deactivate Account' : 'Reactivate Account',
                      icon:
                        u.status === 'active' ? (
                          <UserX className="h-3.5 w-3.5" strokeWidth={1.75} />
                        ) : (
                          <UserCheck className="h-3.5 w-3.5" strokeWidth={1.75} />
                        ),
                      hidden: isSelf,
                      tone: u.status === 'active' ? 'danger' : 'accent',
                      onClick: () => setStatusTarget(u),
                    },
                  ];

                  return (
                    <tr key={u.uid} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      {visibleColumns.name && (
                        <td className="px-6 py-3.5 font-medium text-slate-900 dark:text-slate-100">
                          {u.fullName}
                          {isSelf && (
                            <span className="ml-2 text-[11px] font-normal text-[#009C91]">
                              (You)
                            </span>
                          )}
                          {u.isSample && (
                            <span className="ml-2 text-[11px] font-normal text-slate-400">
                              (Sample)
                            </span>
                          )}
                        </td>
                      )}
                      {visibleColumns.email && (
                        <td className="px-4 py-3.5 font-mono text-slate-600 dark:text-slate-300">
                          {u.email}
                        </td>
                      )}
                      {visibleColumns.role && (
                        <td className="px-4 py-3.5 text-slate-700 dark:text-slate-300">
                          {roleLabel}
                        </td>
                      )}
                      {visibleColumns.department && (
                        <td className="px-4 py-3.5 text-slate-600 dark:text-slate-400">
                          {u.departmentName}
                        </td>
                      )}
                      {visibleColumns.status && (
                        <td className="px-4 py-3.5">
                          {u.status === 'active' ? (
                            <StatusPill
                              tone="success"
                              label="Active"
                              icon={<CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />}
                            />
                          ) : (
                            <StatusPill
                              tone="neutral"
                              label="Inactive"
                              icon={<UserX className="h-3 w-3" strokeWidth={1.75} />}
                            />
                          )}
                        </td>
                      )}
                      {visibleColumns.lastLogin && (
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatDate(u.lastLoginAt, dateFmt, tz)}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-6 py-3.5 text-right">
                        <RowActionMenu items={rowActions} ariaLabel={`Actions for ${u.fullName}`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          totalItems={filteredUsers.length}
          page={safePage}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </section>

      {/* Add / Edit Staff Side Drawer */}
      <SideDrawer
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingUser ? 'Edit Staff Account' : 'Create Staff Account'}
        subtitle={
          editingUser
            ? `Update role and department assignment for ${editingUser.fullName}`
            : 'Provision a new council staff login with role-based access'
        }
        size="md"
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="user-account-form"
              disabled={savingUser}
              className="rounded-lg bg-[#17294B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#20385F] disabled:opacity-60"
            >
              {savingUser ? 'Saving...' : editingUser ? 'Save Account' : 'Create Account'}
            </button>
          </>
        }
      >
        <form id="user-account-form" onSubmit={handleSaveUser} className="space-y-6">
          {formError && (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
              <p>{formError}</p>
            </div>
          )}

          <div>
            <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              1. Account Identity
            </h4>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Full Name *
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              {!editingUser && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Official Email *
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Used as the staff member&apos;s sign-in username
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Initial Password *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    />
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      Minimum 8 characters
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5 dark:border-slate-800">
            <h4 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              2. Role &amp; Department Assignment
            </h4>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Assigned Role *
                </label>
                <select
                  value={role}
                  disabled={isEditingSelf}
                  onChange={(e) => setRole(e.target.value as RoleId)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {DEFAULT_ROLES.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                {isEditingSelf && (
                  <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                    You cannot modify your own administrator role to prevent lockout.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Department / Section *
                </label>
                <select
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#009C91] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </form>
      </SideDrawer>

      <ConfirmDialog
        isOpen={Boolean(statusTarget)}
        title={
          statusTarget?.status === 'active'
            ? 'Deactivate Staff Account'
            : 'Reactivate Staff Account'
        }
        message={
          statusTarget?.status === 'active'
            ? `Deactivating ${statusTarget?.fullName} will immediately block their access while keeping all historical records intact.`
            : `Restore active sign-in access for ${statusTarget?.fullName}?`
        }
        confirmLabel={statusTarget?.status === 'active' ? 'Deactivate' : 'Reactivate'}
        variant={statusTarget?.status === 'active' ? 'warning' : 'primary'}
        busy={togglingStatus}
        onConfirm={handleToggleStatus}
        onCancel={() => setStatusTarget(null)}
      />
    </div>
  );
}
