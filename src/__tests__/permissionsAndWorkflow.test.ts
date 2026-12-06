import { describe, expect, it } from 'vitest';
import { DEFAULT_ROLES, normalizeRoleId, ROLE_ORDER } from '@/src/config/defaultRoles';

describe('Council RBAC Roles & Zero-Deletion Policy', () => {
  it('defines all 7 canonical council roles including Read-only Auditor', () => {
    expect(ROLE_ORDER).toEqual([
      'administrator',
      'council_executive',
      'assistant_council_executive',
      'admin_officer',
      'financial_officer',
      'procurement_officer',
      'auditor',
    ]);
    expect(DEFAULT_ROLES).toHaveLength(7);
  });

  it('maps legacy role identifiers safely without data loss', () => {
    expect(normalizeRoleId('president')).toBe('council_executive');
    expect(normalizeRoleId('secretary')).toBe('assistant_council_executive');
    expect(normalizeRoleId('finance_officer')).toBe('financial_officer');
    expect(normalizeRoleId('store_keeper')).toBe('procurement_officer');
    expect(normalizeRoleId('department_head')).toBe('admin_officer');
    expect(normalizeRoleId('staff_member')).toBe('admin_officer');
  });

  it('grants executive statistics and financial visibility exclusively to admin, executives, and auditor', () => {
    const dashboardOrFinancial = DEFAULT_ROLES.filter(
      (r) => r.permissions.dashboard.view || r.permissions.reports.viewFinancial
    ).map((r) => r.id);

    expect(dashboardOrFinancial.sort()).toEqual(
      ['administrator', 'auditor', 'assistant_council_executive', 'council_executive'].sort()
    );
  });

  it('keeps operational staff strictly scoped to the 6 operational modules', () => {
    for (const officerId of ['admin_officer', 'financial_officer', 'procurement_officer']) {
      const role = DEFAULT_ROLES.find((r) => r.id === officerId)!;
      expect(role.permissions.dashboard.view).toBe(false);
      expect(role.permissions.reports.view).toBe(false);
      expect(role.permissions.administration.view).toBe(false);
      expect(role.permissions.inventory.viewCosts).toBe(false);
      expect(role.permissions.inventory.view).toBe(true);
      expect(role.permissions.stockIn.view).toBe(true);
      expect(role.permissions.stockOut.view).toBe(true);
      expect(role.permissions.requests.view).toBe(true);
      expect(role.permissions.suppliers.view).toBe(true);
      expect(role.permissions.stockCount.view).toBe(true);
    }
  });

  it('enforces read-only boundaries on the Auditor role', () => {
    const auditor = DEFAULT_ROLES.find((r) => r.id === 'auditor')!;
    expect(auditor.permissions.inventory.create).toBe(false);
    expect(auditor.permissions.inventory.edit).toBe(false);
    expect(auditor.permissions.inventory.archive).toBe(false);
    expect(auditor.permissions.stockIn.create).toBe(false);
    expect(auditor.permissions.stockOut.create).toBe(false);
    expect(auditor.permissions.requests.create).toBe(false);
    expect(auditor.permissions.requests.approve).toBe(false);
    expect(auditor.permissions.suppliers.create).toBe(false);
    expect(auditor.permissions.stockCount.approve).toBe(false);
    expect(auditor.permissions.administration.manageUsers).toBe(false);
    expect(auditor.permissions.administration.viewAuditLogs).toBe(true);
    expect(auditor.permissions.reports.viewFinancial).toBe(true);
  });
});
