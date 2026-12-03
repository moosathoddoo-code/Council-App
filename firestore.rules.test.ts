/**
 * Payload-First Security Test Specification for CivicStore Firestore Rules.
 * Covers the Dirty Dozen attack vectors against Identity, Integrity, and State.
 * Intended to be run against the Firebase Emulator Suite (`@firebase/rules-unit-testing`).
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actorRole: 'unauthenticated' | 'staff_member' | 'store_keeper' | 'administrator';
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TEST_CASES: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Unauthenticated client cannot read inventory items',
    collectionPath: 'items/item_01',
    operation: 'get',
    actorRole: 'unauthenticated',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Non-admin cannot create a user profile with administrator role after bootstrap',
    collectionPath: 'users/attacker_uid',
    operation: 'create',
    actorRole: 'staff_member',
    payload: { uid: 'attacker_uid', role: 'administrator', status: 'active' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Staff member cannot escalate own role in users collection',
    collectionPath: 'users/staff_uid',
    operation: 'update',
    actorRole: 'staff_member',
    payload: { role: 'administrator' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Staff member cannot read confidential itemCosts',
    collectionPath: 'itemCosts/item_01',
    operation: 'get',
    actorRole: 'staff_member',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Shadow ghost field rejected on item creation',
    collectionPath: 'items/item_new',
    operation: 'create',
    actorRole: 'store_keeper',
    payload: { id: 'item_new', name: 'Paper', isVerified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Negative stock quantity rejected on item write',
    collectionPath: 'items/item_01',
    operation: 'update',
    actorRole: 'store_keeper',
    payload: { currentQty: -10 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Oversized/invalid document ID rejected by isValidId',
    collectionPath: `items/${'x'.repeat(200)}`,
    operation: 'create',
    actorRole: 'store_keeper',
    payload: { name: 'Poison' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Client-forged timestamp rejected on stock movement',
    collectionPath: 'stockMovements/mov_fake',
    operation: 'create',
    actorRole: 'store_keeper',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Audit logs cannot be updated or deleted even by administrator',
    collectionPath: 'auditLogs/log_01',
    operation: 'delete',
    actorRole: 'administrator',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Non-admin cannot read another user PII profile',
    collectionPath: 'users/other_uid',
    operation: 'get',
    actorRole: 'store_keeper',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Staff member cannot list all departmental stock requests',
    collectionPath: 'stockRequests',
    operation: 'list',
    actorRole: 'staff_member',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Non-sample inventory items cannot be permanently deleted',
    collectionPath: 'items/item_01',
    operation: 'delete',
    actorRole: 'store_keeper',
    expected: 'PERMISSION_DENIED',
  },
];
