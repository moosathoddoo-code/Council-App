import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/firebase/client', () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  FIREBASE_PROJECT_ID: 'council-test-project',
  handleFirestoreError: vi.fn(),
  OperationType: { CREATE: 'create', UPDATE: 'update' },
}));

vi.mock('@/src/context/ThemeContext', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

vi.mock('@/src/context/ToastContext', () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

const mockAuthState = {
  firebaseUser: null,
  userProfile: {
    uid: 'usr_admin_1',
    email: 'admin@council.gov.mv',
    fullName: 'Aishath Mohamed',
    role: 'administrator' as const,
    departmentId: 'dept_admin',
    departmentName: 'Admin',
    status: 'active' as const,
    isSample: false,
    orgId: 'council' as const,
    createdAt: null,
    updatedAt: null,
  },
  appConfig: {
    initialized: false,
    councilName: 'Maldives Island Council',
    councilSubtitle: 'Council Inventory & Supply Management',
    currencySymbol: 'MVR',
    currencyPosition: 'before' as const,
    dateFormat: 'DD MMM YYYY' as const,
    timeZone: 'Indian/Maldives',
    highValueThreshold: 5000,
    lowStockAlertDays: 30,
  },
  configLoading: false,
  authNotice: null,
  profileError: null,
  clearAuthNotice: vi.fn(),
  retryProfileLoad: vi.fn(),
  signIn: vi.fn(),
  signInWithGoogle: vi.fn(),
  sendPasswordReset: vi.fn(),
  logout: vi.fn(),
  getLockoutRemainingMs: () => 0,
  hasPermission: () => true,
};

vi.mock('@/src/context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

import { LoginPage } from '@/src/components/auth/LoginPage';
import { ItemFormModal } from '@/src/components/inventory/ItemFormModal';
import type { MasterLookup } from '@/src/types/inventory';

describe('Security & Mandatory Workflow UI Safeguards', () => {
  it('blocks public first-administrator self-registration even when appConfig.initialized is false', () => {
    render(<LoginPage />);

    expect(screen.queryByRole('button', { name: /create first administrator/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/claim administrator access/i)).not.toBeInTheDocument();
    // Instead guides operator to server-side administrator provisioning
    expect(screen.getByText(/Workspace Initialization Pending/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /View Administrator Provisioning Instructions/i })
    );
    expect(screen.getByText(/Server-Side Administrator Provisioning/i)).toBeInTheDocument();
  });

  it('requires mandatory PO Number and PO Document when registering a new inventory item', () => {
    const categories: MasterLookup[] = [
      { id: 'cat_1', name: 'Office Supplies', isActive: true, isSample: false, orgId: 'council', createdAt: null, updatedAt: null },
    ];
    const units: MasterLookup[] = [
      { id: 'unit_1', name: 'Ream', isActive: true, isSample: false, orgId: 'council', createdAt: null, updatedAt: null },
    ];
    const locations: MasterLookup[] = [
      { id: 'loc_1', name: 'Main Store Room A', isActive: true, isSample: false, orgId: 'council', createdAt: null, updatedAt: null },
    ];

    const { container } = render(
      <ItemFormModal
        isOpen={true}
        editingItem={null}
        existingItems={[]}
        categories={categories}
        units={units}
        locations={locations}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByRole('button', { name: /Create Inventory Item/i })).toBeInTheDocument();

    const nameInput = screen.getByPlaceholderText(/A4 Copy Paper/i);
    fireEvent.change(nameInput, { target: { value: 'Printer Toner Cartridge' } });

    const form = container.querySelector('#inventory-item-drawer-form') as HTMLFormElement;
    fireEvent.submit(form);

    expect(
      screen.getByText(/PO Number is mandatory when adding a new item/i)
    ).toBeInTheDocument();

    const poNumberInput = screen.getByPlaceholderText(/PO-2026-014/i);
    fireEvent.change(poNumberInput, { target: { value: 'PO-2026-108' } });
    fireEvent.submit(form);

    expect(
      screen.getByText(/Uploading the Purchase Order \(PO\) document is mandatory/i)
    ).toBeInTheDocument();
  });
});
