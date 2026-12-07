/**
 * Automated Firestore Security Rules Test Suite (`@firebase/rules-unit-testing`)
 *
 * Run against the Firebase Firestore Emulator (requires Java JDK 17+):
 *   firebase emulators:exec --only firestore "npm run test:rules"
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import { DEFAULT_ROLES } from './src/config/defaultRoles';

const PROJECT_ID = 'council-rules-test';
let testEnv: RulesTestEnvironment;

async function seedRolesAndActors() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const role of DEFAULT_ROLES) {
      await setDoc(doc(db, 'roles', role.id), {
        ...role,
        updatedAt: serverTimestamp(),
      });
    }

    const actors = [
      {
        uid: 'admin_1',
        email: 'admin@council.gov.mv',
        fullName: 'Council Admin',
        role: 'administrator',
        departmentId: 'dept_admin',
        departmentName: 'Admin',
        status: 'active',
      },
      {
        uid: 'exec_1',
        email: 'exec@council.gov.mv',
        fullName: 'Council Executive',
        role: 'council_executive',
        departmentId: 'dept_admin',
        departmentName: 'Admin',
        status: 'active',
      },
      {
        uid: 'officer_1',
        email: 'officer@council.gov.mv',
        fullName: 'Admin Officer',
        role: 'admin_officer',
        departmentId: 'dept_finance',
        departmentName: 'Finance',
        status: 'active',
      },
      {
        uid: 'auditor_1',
        email: 'auditor@council.gov.mv',
        fullName: 'Internal Auditor',
        role: 'auditor',
        departmentId: 'dept_finance',
        departmentName: 'Finance',
        status: 'active',
      },
      {
        uid: 'inactive_1',
        email: 'inactive@council.gov.mv',
        fullName: 'Former Staff',
        role: 'admin_officer',
        departmentId: 'dept_hr',
        departmentName: 'HR',
        status: 'inactive',
      },
    ];

    for (const actor of actors) {
      await setDoc(doc(db, 'users', actor.uid), {
        ...actor,
        isSample: false,
        orgId: 'council',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'userDirectory', actor.uid), {
        uid: actor.uid,
        fullName: actor.fullName,
        role: actor.role,
        departmentId: actor.departmentId,
        departmentName: actor.departmentName,
        status: actor.status,
        isSample: false,
        orgId: 'council',
        updatedAt: serverTimestamp(),
      });
    }

    await setDoc(doc(db, 'items', 'itm_1'), {
      id: 'itm_1',
      itemCode: 'OFF-001',
      name: 'A4 Copy Paper',
      categoryId: 'cat_1',
      categoryName: 'Office Supplies',
      unitId: 'unit_1',
      unitName: 'Ream',
      currentQty: 10,
      reorderLevel: 5,
      locationId: 'loc_1',
      locationName: 'Main Store Room A',
      poNumber: 'PO-2026-001',
      poFileName: 'po.pdf',
      poStoragePath: 'council/purchase-orders/itm_1/po.pdf',
      poFileUrl: 'https://example.com/po.pdf',
      trackExpiry: false,
      isArchived: false,
      isSample: false,
      orgId: 'council',
      createdByUid: 'admin_1',
      updatedByUid: 'admin_1',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'itemCosts', 'itm_1'), {
      itemId: 'itm_1',
      unitCost: 85,
      isSample: false,
      orgId: 'council',
      updatedByUid: 'admin_1',
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'stockRequests', 'req_other'), {
      id: 'req_other',
      requestNo: 'REQ-2026-001',
      departmentId: 'dept_hr',
      departmentName: 'HR',
      requestedByUid: 'exec_1',
      requestedByName: 'Council Executive',
      createdByUid: 'exec_1',
      status: 'submitted',
      totalEstimatedValue: 200,
      itemCount: 1,
      isSample: false,
      orgId: 'council',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'auditLogs', 'aud_1'), {
      id: 'aud_1',
      action: 'SYSTEM_INIT',
      module: 'administration',
      details: 'Initialized baseline',
      actorUid: 'admin_1',
      actorName: 'Council Admin',
      actorRole: 'administrator',
      isSample: false,
      orgId: 'council',
      createdAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'notifications', 'ntf_broadcast'), {
      id: 'ntf_broadcast',
      recipientUid: '',
      title: 'Council Broadcast',
      message: 'Council-wide alert',
      type: 'info',
      isRead: false,
      isSample: false,
      orgId: 'council',
      createdAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'notifications', 'ntf_officer'), {
      id: 'ntf_officer',
      recipientUid: 'officer_1',
      title: 'Officer Alert',
      message: 'Addressed to officer_1',
      type: 'info',
      isRead: false,
      isSample: false,
      orgId: 'council',
      createdAt: serverTimestamp(),
    });

    await setDoc(doc(db, 'notifications', 'ntf_exec'), {
      id: 'ntf_exec',
      recipientUid: 'exec_1',
      title: 'Executive Alert',
      message: 'Addressed to exec_1',
      type: 'warning',
      isRead: false,
      isSample: false,
      orgId: 'council',
      createdAt: serverTimestamp(),
    });
  });
}

beforeAll(async () => {
  const rules = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules,
      host: '127.0.0.1',
      port: 8080,
    },
  });
});

afterAll(async () => {
  if (testEnv) await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedRolesAndActors();
});

describe('Firestore Security Rules Enforcement', () => {
  it('denies unauthenticated access to private collections and bootstrap lock', async () => {
    const anonDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(anonDb, 'items', 'itm_1')));
    await assertFails(getDoc(doc(anonDb, 'users', 'admin_1')));
    await assertFails(getDocs(collection(anonDb, 'appConfig')));
    await assertFails(
      setDoc(doc(anonDb, 'system', 'bootstrap'), { completed: true })
    );
  });

  it('blocks deactivated users even if they hold an old Auth token', async () => {
    const inactiveDb = testEnv.authenticatedContext('inactive_1').firestore();
    await assertFails(getDoc(doc(inactiveDb, 'items', 'itm_1')));
    await assertFails(getDoc(doc(inactiveDb, 'stockRequests', 'req_other')));
    await assertFails(getDocs(query(collection(inactiveDb, 'items'), where('orgId', '==', 'council'))));
  });

  it('prevents privilege escalation and unauthorized PII/cost/audit reads by officers', async () => {
    const officerDb = testEnv.authenticatedContext('officer_1').firestore();
    await assertFails(
      updateDoc(doc(officerDb, 'users', 'officer_1'), {
        role: 'administrator',
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(getDoc(doc(officerDb, 'users', 'exec_1')));
    await assertFails(getDoc(doc(officerDb, 'itemCosts', 'itm_1')));
    await assertFails(getDoc(doc(officerDb, 'auditLogs', 'aud_1')));
    await assertFails(getDoc(doc(officerDb, 'stockRequests', 'req_other')));
  });

  it('enforces read-only access for Auditor and executive reads for Council Executive', async () => {
    const auditorDb = testEnv.authenticatedContext('auditor_1').firestore();
    await assertSucceeds(getDoc(doc(auditorDb, 'items', 'itm_1')));
    await assertSucceeds(getDoc(doc(auditorDb, 'itemCosts', 'itm_1')));
    await assertSucceeds(getDoc(doc(auditorDb, 'auditLogs', 'aud_1')));
    await assertFails(
      updateDoc(doc(auditorDb, 'items', 'itm_1'), {
        name: 'Tampered',
        updatedByUid: 'auditor_1',
        updatedAt: serverTimestamp(),
      })
    );

    const execDb = testEnv.authenticatedContext('exec_1').firestore();
    await assertSucceeds(getDoc(doc(execDb, 'itemCosts', 'itm_1')));
    await assertSucceeds(getDoc(doc(execDb, 'auditLogs', 'aud_1')));
  });

  it('blocks un-paired direct item quantity mutation and enforces atomic transaction pairing', async () => {
    const officerDb = testEnv.authenticatedContext('officer_1').firestore();

    // Direct quantity mutation without paired stockMovements write must fail
    await assertFails(
      updateDoc(doc(officerDb, 'items', 'itm_1'), {
        currentQty: 99,
        updatedByUid: 'officer_1',
        updatedAt: serverTimestamp(),
      })
    );

    // Paired atomic stock_in transaction succeeds
    await assertSucceeds(
      runTransaction(officerDb, async (tx) => {
        const itemRef = doc(officerDb, 'items', 'itm_1');
        const movRef = doc(officerDb, 'stockMovements', 'mov_atomic_1');
        tx.update(itemRef, {
          currentQty: 15,
          lastMovementId: 'mov_atomic_1',
          updatedByUid: 'officer_1',
          updatedAt: serverTimestamp(),
        });
        tx.set(movRef, {
          id: 'mov_atomic_1',
          itemId: 'itm_1',
          itemCode: 'OFF-001',
          itemName: 'A4 Copy Paper',
          movementType: 'stock_in',
          quantityChange: 5,
          previousQty: 10,
          newQty: 15,
          unitName: 'Ream',
          reason: 'Supplier delivery',
          performedByUid: 'officer_1',
          performedByName: 'Admin Officer',
          isSample: false,
          orgId: 'council',
          createdAt: serverTimestamp(),
        });
      })
    );
  });

  it('enforces zero permanent deletion across all collections even for Administrator', async () => {
    const adminDb = testEnv
      .authenticatedContext('admin_1', { role: 'administrator', status: 'active' })
      .firestore();

    await assertFails(deleteDoc(doc(adminDb, 'items', 'itm_1')));
    await assertFails(deleteDoc(doc(adminDb, 'itemCosts', 'itm_1')));
    await assertFails(deleteDoc(doc(adminDb, 'stockRequests', 'req_other')));
    await assertFails(deleteDoc(doc(adminDb, 'auditLogs', 'aud_1')));
    await assertFails(deleteDoc(doc(adminDb, 'users', 'officer_1')));
  });

  it('scopes notification list/get/update for non-admin users to own and broadcast only', async () => {
    const officerDb = testEnv.authenticatedContext('officer_1').firestore();

    // Non-admin can list their own notifications and broadcast notifications
    await assertSucceeds(
      getDocs(
        query(
          collection(officerDb, 'notifications'),
          where('orgId', '==', 'council'),
          where('recipientUid', '==', 'officer_1'),
          orderBy('createdAt', 'desc'),
          limit(50)
        )
      )
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(officerDb, 'notifications'),
          where('orgId', '==', 'council'),
          where('recipientUid', '==', ''),
          orderBy('createdAt', 'desc'),
          limit(50)
        )
      )
    );
    await assertSucceeds(updateDoc(doc(officerDb, 'notifications', 'ntf_officer'), { isRead: true }));

    // Non-admin cannot list unfiltered notifications, query another user's notifications, or read/update them
    await assertFails(
      getDocs(query(collection(officerDb, 'notifications'), where('orgId', '==', 'council')))
    );
    await assertFails(
      getDocs(
        query(
          collection(officerDb, 'notifications'),
          where('orgId', '==', 'council'),
          where('recipientUid', '==', 'exec_1')
        )
      )
    );
    await assertFails(getDoc(doc(officerDb, 'notifications', 'ntf_exec')));
    await assertFails(updateDoc(doc(officerDb, 'notifications', 'ntf_exec'), { isRead: true }));
  });
});
