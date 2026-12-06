import * as crypto from 'node:crypto';
import * as admin from 'firebase-admin';
import { onCall, HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { defineSecret } from 'firebase-functions/params';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

admin.initializeApp();

const DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-e03801eb-19f3-44ce-9cc8-9f56a004a5d7';
const REGION = process.env.FUNCTION_REGION || 'asia-south1';
const bootstrapSecretParam = defineSecret('BOOTSTRAP_ADMIN_SECRET');

function getDb() {
  return DATABASE_ID === '(default)' ? getFirestore() : getFirestore(DATABASE_ID);
}

type CanonicalRole =
  | 'administrator'
  | 'council_executive'
  | 'assistant_council_executive'
  | 'admin_officer'
  | 'financial_officer'
  | 'procurement_officer'
  | 'auditor';

const LEGACY_ROLE_MAP: Record<string, CanonicalRole> = {
  administrator: 'administrator',
  council_executive: 'council_executive',
  assistant_council_executive: 'assistant_council_executive',
  admin_officer: 'admin_officer',
  financial_officer: 'financial_officer',
  procurement_officer: 'procurement_officer',
  auditor: 'auditor',
  president: 'council_executive',
  secretary: 'assistant_council_executive',
  finance_officer: 'financial_officer',
  store_keeper: 'procurement_officer',
  department_head: 'admin_officer',
  staff_member: 'admin_officer',
};

function normalizeRole(role: unknown): CanonicalRole {
  if (typeof role !== 'string') return 'admin_officer';
  return LEGACY_ROLE_MAP[role] ?? 'admin_officer';
}

function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

async function assertActiveAdministrator(request: CallableRequest<unknown>) {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }
  const uid = request.auth.uid;
  const tokenRole = normalizeRole(request.auth.token.role);
  const db = getDb();
  const userSnap = await db.collection('users').doc(uid).get();
  if (!userSnap.exists) {
    throw new HttpsError('permission-denied', 'Administrator profile was not found.');
  }
  const userData = userSnap.data() as { role?: string; status?: string; fullName?: string };
  if (userData.status !== 'active') {
    throw new HttpsError('permission-denied', 'Your account is deactivated.');
  }
  if (tokenRole !== 'administrator' && normalizeRole(userData.role) !== 'administrator') {
    throw new HttpsError('permission-denied', 'Administrator role is required.');
  }
  return { uid, fullName: userData.fullName || request.auth.token.name || 'Administrator' };
}

/**
 * 1. One-time server-enforced Initial Administrator Bootstrap.
 * Requires server-side secret BOOTSTRAP_ADMIN_SECRET and permanently locks `system/bootstrap`.
 */
export const bootstrapInitialAdmin = onCall(
  { region: REGION, secrets: [bootstrapSecretParam] },
  async (request) => {
    const data = (request.data ?? {}) as {
      secret?: string;
      email?: string;
      fullName?: string;
      password?: string;
      councilName?: string;
    };

    const configuredSecret = bootstrapSecretParam.value();
    if (!configuredSecret || !data.secret || !constantTimeEquals(data.secret, configuredSecret)) {
      throw new HttpsError('permission-denied', 'Invalid bootstrap authorization secret.');
    }

    const email = (data.email || '').trim().toLowerCase();
    const fullName = (data.fullName || 'Council Administrator').trim();
    const councilName = (data.councilName || 'Maldives Island Council').trim();
    if (!email || !email.includes('@')) {
      throw new HttpsError('invalid-argument', 'A valid administrator email is required.');
    }

    const db = getDb();
    const bootstrapRef = db.collection('system').doc('bootstrap');
    const bootstrapSnap = await bootstrapRef.get();
    if (bootstrapSnap.exists && bootstrapSnap.data()?.completed === true) {
      throw new HttpsError(
        'failed-precondition',
        'Initial administrator bootstrap has already been completed and locked.'
      );
    }

    let authUser: admin.auth.UserRecord;
    try {
      authUser = await admin.auth().getUserByEmail(email);
    } catch {
      if (!data.password || data.password.length < 10) {
        throw new HttpsError(
          'invalid-argument',
          'Password of at least 10 characters is required when creating a new admin account.'
        );
      }
      authUser = await admin.auth().createUser({
        email,
        password: data.password,
        displayName: fullName,
        emailVerified: true,
      });
    }

    await admin.auth().setCustomUserClaims(authUser.uid, {
      role: 'administrator',
      status: 'active',
    });

    const now = FieldValue.serverTimestamp();
    const batch = db.batch();

    batch.set(
      db.collection('users').doc(authUser.uid),
      {
        uid: authUser.uid,
        email,
        fullName,
        role: 'administrator',
        departmentId: 'dept_admin',
        departmentName: 'Admin',
        status: 'active',
        isSample: false,
        orgId: 'council',
        createdAt: now,
        updatedAt: now,
      },
      { merge: true }
    );

    batch.set(
      db.collection('userDirectory').doc(authUser.uid),
      {
        uid: authUser.uid,
        fullName,
        role: 'administrator',
        departmentId: 'dept_admin',
        departmentName: 'Admin',
        status: 'active',
        isSample: false,
        orgId: 'council',
        updatedAt: now,
      },
      { merge: true }
    );

    batch.set(
      db.collection('appConfig').doc('public'),
      {
        initialized: true,
        councilName,
        councilSubtitle: 'Council Inventory & Supply Management',
        currencySymbol: 'MVR',
        currencyPosition: 'before',
        dateFormat: 'DD MMM YYYY',
        timeZone: 'Indian/Maldives',
        highValueThreshold: 5000,
        lowStockAlertDays: 30,
        approvalWorkflow: {
          requireDepartmentApproval: true,
          requireExecutiveForHighValue: true,
        },
        updatedAt: now,
      },
      { merge: true }
    );

    batch.set(bootstrapRef, {
      completed: true,
      initialAdminUid: authUser.uid,
      lockedAt: now,
      orgId: 'council',
    });

    const auditRef = db.collection('auditLogs').doc(`aud_boot_${Date.now()}`);
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'INITIAL_ADMIN_BOOTSTRAPPED',
      module: 'administration',
      targetId: authUser.uid,
      targetLabel: fullName,
      details: `Server-provisioned initial administrator (${email}) and locked public bootstrap.`,
      actorUid: authUser.uid,
      actorName: fullName,
      actorRole: 'administrator',
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });

    await batch.commit();

    return { ok: true, uid: authUser.uid, email };
  }
);

/**
 * 2. Automatic Custom Claims Sync & Immediate Token Revocation on Role/Status Change.
 */
export const syncUserClaimsOnWrite = onDocumentWritten(
  {
    region: REGION,
    database: DATABASE_ID,
    document: 'users/{uid}',
  },
  async (event) => {
    const uid = event.params.uid;
    const afterData = event.data?.after.data() as
      | { role?: string; status?: string }
      | undefined;
    const beforeData = event.data?.before.data() as
      | { role?: string; status?: string }
      | undefined;

    if (!afterData) return;

    const nextRole = normalizeRole(afterData.role);
    const nextStatus = afterData.status === 'inactive' ? 'inactive' : 'active';
    const prevRole = beforeData ? normalizeRole(beforeData.role) : undefined;
    const prevStatus = beforeData?.status;

    if (prevRole === nextRole && prevStatus === nextStatus) {
      return;
    }

    try {
      await admin.auth().setCustomUserClaims(uid, {
        role: nextRole,
        status: nextStatus,
      });

      if (nextStatus !== 'active' || (prevRole && prevRole !== nextRole)) {
        await admin.auth().revokeRefreshTokens(uid);
      }
      if (nextStatus !== 'active') {
        await admin.auth().updateUser(uid, { disabled: true });
      } else if (prevStatus === 'inactive' && nextStatus === 'active') {
        await admin.auth().updateUser(uid, { disabled: false });
      }
    } catch (err) {
      console.error(`Failed syncing custom claims for user ${uid}:`, err);
    }
  }
);

/**
 * 3. Server-enforced Admin User Provisioning.
 */
export const adminCreateUser = onCall({ region: REGION }, async (request) => {
  const adminActor = await assertActiveAdministrator(request);
  const data = (request.data ?? {}) as {
    email?: string;
    password?: string;
    fullName?: string;
    role?: string;
    departmentId?: string;
    departmentName?: string;
  };

  const email = (data.email || '').trim().toLowerCase();
  const fullName = (data.fullName || '').trim();
  const password = data.password || '';
  const role = normalizeRole(data.role);
  const departmentId = (data.departmentId || 'dept_admin').trim();
  const departmentName = (data.departmentName || 'Admin').trim();

  if (!email || !email.includes('@')) {
    throw new HttpsError('invalid-argument', 'Valid email address is required.');
  }
  if (fullName.length < 2) {
    throw new HttpsError('invalid-argument', 'Full name must be at least 2 characters.');
  }
  if (password.length < 8) {
    throw new HttpsError('invalid-argument', 'Temporary password must be at least 8 characters.');
  }

  const authUser = await admin.auth().createUser({
    email,
    password,
    displayName: fullName,
  });

  await admin.auth().setCustomUserClaims(authUser.uid, {
    role,
    status: 'active',
  });

  const db = getDb();
  const now = FieldValue.serverTimestamp();
  const batch = db.batch();

  batch.set(db.collection('users').doc(authUser.uid), {
    uid: authUser.uid,
    email,
    fullName,
    role,
    departmentId,
    departmentName,
    status: 'active',
    isSample: false,
    orgId: 'council',
    createdAt: now,
    updatedAt: now,
  });

  batch.set(db.collection('userDirectory').doc(authUser.uid), {
    uid: authUser.uid,
    fullName,
    role,
    departmentId,
    departmentName,
    status: 'active',
    isSample: false,
    orgId: 'council',
    updatedAt: now,
  });

  const auditRef = db.collection('auditLogs').doc(`aud_usr_${Date.now()}`);
  batch.set(auditRef, {
    id: auditRef.id,
    action: 'USER_PROVISIONED_SERVER',
    module: 'users',
    targetId: authUser.uid,
    targetLabel: fullName,
    details: `Administrator ${adminActor.fullName} created user ${fullName} (${email}) with role ${role}.`,
    actorUid: adminActor.uid,
    actorName: adminActor.fullName,
    actorRole: 'administrator',
    isSample: false,
    orgId: 'council',
    createdAt: now,
  });

  await batch.commit();
  return { uid: authUser.uid, email, role };
});

/**
 * 4. Server-enforced Role & Status Modification (blocks self-lockout / self-escalation).
 */
export const adminUpdateUserAccess = onCall({ region: REGION }, async (request) => {
  const adminActor = await assertActiveAdministrator(request);
  const data = (request.data ?? {}) as {
    targetUid?: string;
    role?: string;
    status?: 'active' | 'inactive';
    departmentId?: string;
    departmentName?: string;
    fullName?: string;
  };

  const targetUid = (data.targetUid || '').trim();
  if (!targetUid) {
    throw new HttpsError('invalid-argument', 'targetUid is required.');
  }

  const db = getDb();
  const userRef = db.collection('users').doc(targetUid);
  const snap = await userRef.get();
  if (!snap.exists) {
    throw new HttpsError('not-found', 'Target user profile does not exist.');
  }

  const existing = snap.data() as {
    role: string;
    status: 'active' | 'inactive';
    fullName: string;
    departmentId: string;
    departmentName: string;
  };

  const nextRole = data.role ? normalizeRole(data.role) : normalizeRole(existing.role);
  const nextStatus = data.status ?? existing.status;

  if (targetUid === adminActor.uid && (nextRole !== existing.role || nextStatus !== existing.status)) {
    throw new HttpsError(
      'failed-precondition',
      'Administrators cannot change their own role or deactivate their own account.'
    );
  }

  await admin.auth().setCustomUserClaims(targetUid, {
    role: nextRole,
    status: nextStatus,
  });

  if (nextStatus === 'inactive') {
    await admin.auth().updateUser(targetUid, { disabled: true });
    await admin.auth().revokeRefreshTokens(targetUid);
  } else {
    await admin.auth().updateUser(targetUid, { disabled: false });
    if (nextRole !== normalizeRole(existing.role)) {
      await admin.auth().revokeRefreshTokens(targetUid);
    }
  }

  const nextFullName = (data.fullName || existing.fullName).trim();
  const nextDeptId = (data.departmentId || existing.departmentId).trim();
  const nextDeptName = (data.departmentName || existing.departmentName).trim();
  const now = FieldValue.serverTimestamp();

  const batch = db.batch();
  batch.update(userRef, {
    fullName: nextFullName,
    role: nextRole,
    status: nextStatus,
    departmentId: nextDeptId,
    departmentName: nextDeptName,
    updatedAt: now,
  });

  batch.update(db.collection('userDirectory').doc(targetUid), {
    fullName: nextFullName,
    role: nextRole,
    status: nextStatus,
    departmentId: nextDeptId,
    departmentName: nextDeptName,
    updatedAt: now,
  });

  const auditRef = db.collection('auditLogs').doc(`aud_uacc_${Date.now()}`);
  batch.set(auditRef, {
    id: auditRef.id,
    action: 'USER_ACCESS_UPDATED_SERVER',
    module: 'users',
    targetId: targetUid,
    targetLabel: nextFullName,
    previousValues: JSON.stringify({ role: existing.role, status: existing.status }),
    newValues: JSON.stringify({ role: nextRole, status: nextStatus }),
    details: `Updated access for ${nextFullName}: role ${existing.role} -> ${nextRole}, status ${existing.status} -> ${nextStatus}.`,
    actorUid: adminActor.uid,
    actorName: adminActor.fullName,
    actorRole: 'administrator',
    isSample: false,
    orgId: 'council',
    createdAt: now,
  });

  await batch.commit();
  return { ok: true, targetUid, role: nextRole, status: nextStatus };
});

/**
 * 5. Server-Authoritative Stock Operation Callable (Stock In / Out / Adjustment / Transfer).
 */
export const executeStockOperationServer = onCall({ region: REGION }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication is required.');
  }

  const data = (request.data ?? {}) as {
    movementType?: 'stock_in' | 'stock_out' | 'adjustment' | 'transfer';
    itemId?: string;
    quantity?: number;
    toLocationId?: string;
    toLocationName?: string;
    referenceNo?: string;
    reason?: string;
    departmentName?: string;
    supplierName?: string;
    recipientName?: string;
    idempotencyKey?: string;
  };

  if (!data.itemId || !data.movementType) {
    throw new HttpsError('invalid-argument', 'itemId and movementType are required.');
  }

  const db = getDb();
  const uid = request.auth.uid;
  const userSnap = await db.collection('users').doc(uid).get();
  if (!userSnap.exists || userSnap.data()?.status !== 'active') {
    throw new HttpsError('permission-denied', 'Active user profile is required.');
  }
  const actor = userSnap.data() as { fullName: string; role: string };
  const actorRole = normalizeRole(actor.role);

  if (actorRole === 'auditor') {
    throw new HttpsError('permission-denied', 'Read-only auditors cannot mutate stock balances.');
  }

  const res = await db.runTransaction(async (tx) => {
    if (data.idempotencyKey) {
      const idemRef = db.collection('idempotencyKeys').doc(data.idempotencyKey);
      const idemSnap = await tx.get(idemRef);
      if (idemSnap.exists) {
        throw new HttpsError('already-exists', 'Duplicate transaction prevented.');
      }
      tx.set(idemRef, {
        id: data.idempotencyKey,
        operation: `server_${data.movementType}`,
        createdByUid: uid,
        orgId: 'council',
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    const itemRef = db.collection('items').doc(data.itemId!);
    const itemSnap = await tx.get(itemRef);
    if (!itemSnap.exists) {
      throw new HttpsError('not-found', 'Inventory item not found.');
    }
    const item = itemSnap.data() as {
      id: string;
      itemCode: string;
      name: string;
      unitName: string;
      currentQty: number;
      locationId: string;
      locationName: string;
      isArchived: boolean;
    };

    if (item.isArchived) {
      throw new HttpsError('failed-precondition', 'Archived items cannot be transacted.');
    }

    const qtyInput = Number(data.quantity ?? 0);
    let previousQty = item.currentQty;
    let quantityChange = 0;
    let newQty = item.currentQty;

    if (data.movementType === 'stock_in') {
      if (!Number.isFinite(qtyInput) || qtyInput <= 0) {
        throw new HttpsError('invalid-argument', 'Quantity must be greater than zero.');
      }
      quantityChange = qtyInput;
      newQty = previousQty + qtyInput;
    } else if (data.movementType === 'stock_out') {
      if (!Number.isFinite(qtyInput) || qtyInput <= 0) {
        throw new HttpsError('invalid-argument', 'Quantity must be greater than zero.');
      }
      if (qtyInput > previousQty) {
        throw new HttpsError(
          'failed-precondition',
          `Insufficient stock: available ${previousQty}, requested ${qtyInput}.`
        );
      }
      quantityChange = -qtyInput;
      newQty = previousQty - qtyInput;
    } else if (data.movementType === 'adjustment') {
      if (!Number.isFinite(qtyInput) || qtyInput < 0) {
        throw new HttpsError('invalid-argument', 'Adjusted quantity cannot be negative.');
      }
      quantityChange = qtyInput - previousQty;
      newQty = qtyInput;
    } else if (data.movementType === 'transfer') {
      if (!data.toLocationId || !data.toLocationName) {
        throw new HttpsError('invalid-argument', 'Destination location is required for transfer.');
      }
    }

    const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const now = FieldValue.serverTimestamp();

    tx.update(itemRef, {
      currentQty: newQty,
      ...(data.movementType === 'transfer'
        ? { locationId: data.toLocationId, locationName: data.toLocationName }
        : {}),
      lastMovementId: movId,
      updatedByUid: uid,
      updatedAt: now,
    });

    tx.set(db.collection('stockMovements').doc(movId), {
      id: movId,
      itemId: item.id,
      itemCode: item.itemCode,
      itemName: item.name,
      movementType: data.movementType,
      quantityChange,
      previousQty,
      newQty,
      unitName: item.unitName,
      ...(data.departmentName ? { departmentName: data.departmentName } : {}),
      ...(data.supplierName ? { supplierName: data.supplierName } : {}),
      ...(data.recipientName ? { recipientName: data.recipientName } : {}),
      ...(data.movementType === 'transfer'
        ? {
            fromLocationId: item.locationId,
            fromLocationName: item.locationName,
            toLocationId: data.toLocationId,
            toLocationName: data.toLocationName,
          }
        : {}),
      referenceNo: data.referenceNo || movId,
      idempotencyKey: data.idempotencyKey || movId,
      reason: (data.reason || `Server ${data.movementType}`).slice(0, 200),
      performedByUid: uid,
      performedByName: actor.fullName,
      effectiveDate: new Date().toISOString().slice(0, 10),
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });

    const audId = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    tx.set(db.collection('auditLogs').doc(audId), {
      id: audId,
      action: `SERVER_${data.movementType!.toUpperCase()}`,
      module: data.movementType === 'stock_in' ? 'stockIn' : 'stockOut',
      targetId: item.id,
      targetLabel: `${item.itemCode} — ${item.name}`,
      referenceNo: data.referenceNo || movId,
      details: `Server-verified ${data.movementType} for ${item.name}: ${previousQty} -> ${newQty}.`,
      actorUid: uid,
      actorName: actor.fullName,
      actorRole,
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });

    return { movementId: movId, previousQty, newQty };
  });

  return res;
});
