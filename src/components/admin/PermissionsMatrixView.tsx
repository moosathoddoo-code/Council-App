import React, { useState } from 'react';
import { Shield, RotateCcw, Save, Lock } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase/client';
import { recordAuditLog } from '@/src/firebase/seedService';
import { DEFAULT_ROLES, ROLE_ORDER } from '@/src/config/defaultRoles';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import { ConfirmDialog } from '@/src/components/common/ConfirmDialog';
import { StatusPill } from '@/src/components/common/StatusBadge';
import type { ModuleKey, RoleDefinition, RoleId, RolePermissions } from '@/src/types/inventory';

interface PermissionsMatrixViewProps {
  roles: RoleDefinition[];
}

const MODULE_ROWS: {
  module: ModuleKey;
  label: string;
  actions: { key: string; label: string }[];
}[] = [
  {
    module: 'dashboard',
    label: 'Dashboard',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    module: 'inventory',
    label: 'Inventory & Items',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'viewCosts', label: 'View Costs' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'archive', label: 'Archive' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    module: 'stockIn',
    label: 'Stock In (Receiving)',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'archive', label: 'Archive' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    module: 'stockOut',
    label: 'Stock Out (Issuing)',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'archive', label: 'Archive' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    module: 'requests',
    label: 'Requests & Approvals',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'viewAll', label: 'View All Depts' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'approve', label: 'Approve' },
      { key: 'approveHighValue', label: 'High-Value Approve' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    module: 'suppliers',
    label: 'Purchase Orders & Suppliers',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'archive', label: 'Archive' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    module: 'stockCount',
    label: 'Stock Count & Adjustments',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'edit', label: 'Edit' },
      { key: 'approve', label: 'Approve' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    module: 'reports',
    label: 'Reports',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'viewFinancial', label: 'Financial Reports' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    module: 'administration',
    label: 'Administration',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'manageUsers', label: 'Manage Users' },
      { key: 'manageRoles', label: 'Manage Roles' },
      { key: 'manageSettings', label: 'System Settings' },
      { key: 'viewAuditLogs', label: 'Audit Logs' },
    ],
  },
];

export function PermissionsMatrixView({ roles }: PermissionsMatrixViewProps) {
  const { userProfile } = useAuth();
  const { showToast } = useToast();
  const [selectedRoleId, setSelectedRoleId] = useState<RoleId>('council_executive');
  const [draftPerms, setDraftPerms] = useState<RolePermissions | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const orderedRoles = ROLE_ORDER.map(
    (id) => roles.find((r) => r.id === id) ?? DEFAULT_ROLES.find((r) => r.id === id)!
  );
  const currentRole = orderedRoles.find((r) => r.id === selectedRoleId) ?? orderedRoles[0];
  const effectivePerms = draftPerms ?? currentRole.permissions;
  const isLockedAdmin = currentRole.id === 'administrator';

  const handleSelectRole = (id: RoleId) => {
    setSelectedRoleId(id);
    setDraftPerms(null);
  };

  const togglePerm = (module: ModuleKey, action: string) => {
    if (isLockedAdmin) return;
    const base = structuredClone(effectivePerms);
    const modRecord = base[module] as Record<string, boolean>;
    modRecord[action] = !modRecord[action];
    setDraftPerms(base);
  };

  const handleSave = async () => {
    if (!userProfile || !draftPerms || isLockedAdmin) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'roles', currentRole.id), {
        permissions: draftPerms,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        action: 'ROLE_PERMISSIONS_UPDATED',
        module: 'administration',
        targetId: currentRole.id,
        targetLabel: currentRole.name,
        details: `Updated permissions matrix for role "${currentRole.name}".`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });
      setDraftPerms(null);
      showToast('Permissions saved', 'success', `${currentRole.name} rules updated in Firestore.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `roles/${currentRole.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    if (!userProfile || isLockedAdmin) return;
    const def = DEFAULT_ROLES.find((r) => r.id === currentRole.id);
    if (!def) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'roles', currentRole.id), {
        permissions: def.permissions,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        action: 'ROLE_PERMISSIONS_RESET',
        module: 'administration',
        targetId: currentRole.id,
        targetLabel: currentRole.name,
        details: `Reset permissions to council defaults for role "${currentRole.name}".`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });
      setDraftPerms(null);
      setConfirmResetOpen(false);
      showToast('Role reset to default', 'info', currentRole.name);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `roles/${currentRole.id}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="erp-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#17294B] text-white">
              <Shield className="h-5 w-5" strokeWidth={1.75} />
            </div>
            <div>
              <h2 className="erp-section-title">Role Permissions Matrix</h2>
              <p className="erp-caption mt-0.5">
                Changes saved here update Firestore roles immediately and are enforced across navigation and security rules.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isLockedAdmin && (
              <button
                type="button"
                onClick={() => setConfirmResetOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
                Reset Defaults
              </button>
            )}
            <button
              type="button"
              disabled={!draftPerms || saving || isLockedAdmin}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#17294B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#20385F] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" strokeWidth={1.75} />
              {saving ? 'Saving...' : 'Save Role Changes'}
            </button>
          </div>
        </div>

        {/* Role Selector Tabs */}
        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          {orderedRoles.map((role) => (
            <button
              key={role.id}
              type="button"
              onClick={() => handleSelectRole(role.id)}
              className={`whitespace-nowrap rounded-lg px-3.5 py-2 text-xs font-semibold ${
                currentRole.id === role.id
                  ? 'bg-[#17294B] text-white dark:bg-[#009C91]'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {role.name}
            </button>
          ))}
        </div>
      </div>

      {/* Selected Role Matrix */}
      <div className="erp-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div>
            <h3 className="erp-section-title">{currentRole.name}</h3>
            <p className="erp-caption mt-0.5">{currentRole.description}</p>
          </div>
          {isLockedAdmin && (
            <StatusPill
              tone="neutral"
              label="Protected System Role"
              icon={<Lock className="h-3 w-3" strokeWidth={1.75} />}
            />
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
              <tr>
                <th className="w-64 px-6 py-3">Module</th>
                <th className="px-6 py-3">Allowed Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {MODULE_ROWS.map((row) => {
                const modState = (effectivePerms[row.module] ?? {}) as Record<string, boolean>;
                return (
                  <tr
                    key={row.module}
                    className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-6 py-4 align-top font-semibold text-slate-900 dark:text-slate-100">
                      {row.label}
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap gap-2.5">
                        {row.actions.map((act) => {
                          const checked = Boolean(modState[act.key]);
                          return (
                            <label
                              key={act.key}
                              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                                checked
                                  ? 'border-teal-200 bg-teal-50/70 text-[#17294B] dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-200'
                                  : 'border-slate-200 bg-white text-slate-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400'
                              } ${isLockedAdmin ? 'cursor-not-allowed opacity-75' : 'cursor-pointer'}`}
                            >
                              <input
                                type="checkbox"
                                disabled={isLockedAdmin}
                                checked={checked}
                                onChange={() => togglePerm(row.module, act.key)}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-[#009C91] focus:ring-[#009C91]"
                              />
                              {act.label}
                            </label>
                          );
                        })}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmResetOpen}
        title="Reset Role Permissions"
        message={`Restore default council permissions for "${currentRole.name}"?`}
        confirmLabel="Reset to Default"
        variant="warning"
        busy={saving}
        onConfirm={handleResetDefault}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
}
