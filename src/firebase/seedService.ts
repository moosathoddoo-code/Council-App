import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import {
  db,
  OperationType,
  handleFirestoreError,
  createSecondaryUserAccount,
} from '@/src/firebase/client';
import { DEFAULT_ROLES } from '@/src/config/defaultRoles';
import {
  SAMPLE_CATEGORIES,
  SAMPLE_DEPARTMENTS,
  SAMPLE_ITEMS,
  SAMPLE_LOCATIONS,
  SAMPLE_ROLE_USERS,
  SAMPLE_UNITS,
} from '@/src/config/sampleData';
import type { RoleId } from '@/src/types/inventory';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Commits Firestore write operations in small batches (default max 8 writes/batch)
 * so security rules never exceed Firestore's 20 document-read limit per batch.
 */
export async function commitOpsInChunks(
  ops: ((batch: WriteBatch) => void)[],
  chunkSize = 8,
  errorPath = 'batchWrite'
): Promise<void> {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const chunk = ops.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    chunk.forEach((apply) => apply(batch));
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, errorPath);
    }
  }
}

export async function recordAuditLog(params: {
  action: string;
  module: string;
  targetId?: string;
  targetLabel?: string;
  details: string;
  actorUid: string;
  actorName: string;
  actorRole: RoleId;
  isSample?: boolean;
}): Promise<void> {
  const logId = makeId('aud');
  const batch = writeBatch(db);
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    action: params.action.slice(0, 80),
    module: params.module.slice(0, 40),
    ...(params.targetId ? { targetId: params.targetId.slice(0, 80) } : {}),
    ...(params.targetLabel ? { targetLabel: params.targetLabel.slice(0, 160) } : {}),
    details: params.details.slice(0, 500),
    actorUid: params.actorUid,
    actorName: params.actorName.slice(0, 100),
    actorRole: params.actorRole,
    isSample: Boolean(params.isSample),
    orgId: 'council',
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${logId}`);
  }
}

/**
 * Idempotently seeds default roles and master lookups (categories, units, departments, locations)
 * in small chunks whenever any of those collections are empty.
 */
export async function ensureDefaultRolesAndLookups(): Promise<void> {
  const now = serverTimestamp();
  const ops: ((batch: WriteBatch) => void)[] = [];

  const [rolesSnap, catSnap, unitSnap, deptSnap, locSnap] = await Promise.all([
    getDocs(query(collection(db, 'roles'), where('orgId', '==', 'council'))),
    getDocs(query(collection(db, 'categories'), where('orgId', '==', 'council'))),
    getDocs(query(collection(db, 'units'), where('orgId', '==', 'council'))),
    getDocs(query(collection(db, 'departments'), where('orgId', '==', 'council'))),
    getDocs(query(collection(db, 'locations'), where('orgId', '==', 'council'))),
  ]);

  const existingRoleIds = new Set(rolesSnap.docs.map((d) => d.id));
  for (const role of DEFAULT_ROLES) {
    if (!existingRoleIds.has(role.id)) {
      ops.push((b) =>
        b.set(doc(db, 'roles', role.id), {
          ...role,
          updatedAt: now,
        })
      );
    } else if (role.id === 'council_executive' || role.id === 'assistant_council_executive') {
      const existingDoc = rolesSnap.docs.find((d) => d.id === role.id);
      const existingData = existingDoc?.data() as {
        permissions?: Record<string, Record<string, boolean>>;
      } | undefined;
      if (existingData?.permissions?.administration?.viewAuditLogs !== true) {
        const nextPermissions = {
          ...(existingData?.permissions ?? role.permissions),
          administration: {
            ...(existingData?.permissions?.administration ?? role.permissions.administration),
            view: true,
            viewAuditLogs: true,
          },
        };
        ops.push((b) =>
          b.update(doc(db, 'roles', role.id), {
            permissions: nextPermissions,
            updatedAt: now,
          })
        );
      }
    }
  }

  if (catSnap.empty) {
    for (const cat of SAMPLE_CATEGORIES) {
      ops.push((b) =>
        b.set(doc(db, 'categories', cat.id), {
          ...cat,
          isActive: true,
          isSample: false,
          orgId: 'council',
          createdAt: now,
          updatedAt: now,
        })
      );
    }
  }

  if (unitSnap.empty) {
    for (const unit of SAMPLE_UNITS) {
      ops.push((b) =>
        b.set(doc(db, 'units', unit.id), {
          ...unit,
          isActive: true,
          isSample: false,
          orgId: 'council',
          createdAt: now,
          updatedAt: now,
        })
      );
    }
  }

  if (deptSnap.empty) {
    for (const dept of SAMPLE_DEPARTMENTS) {
      ops.push((b) =>
        b.set(doc(db, 'departments', dept.id), {
          ...dept,
          isActive: true,
          isSample: false,
          orgId: 'council',
          createdAt: now,
          updatedAt: now,
        })
      );
    }
  }

  if (locSnap.empty) {
    for (const loc of SAMPLE_LOCATIONS) {
      ops.push((b) =>
        b.set(doc(db, 'locations', loc.id), {
          ...loc,
          isActive: true,
          isSample: false,
          orgId: 'council',
          createdAt: now,
          updatedAt: now,
        })
      );
    }
  }

  if (ops.length > 0) {
    await commitOpsInChunks(ops, 6, 'rolesAndLookups');
  }
}

/**
 * First-run atomic bootstrap:
 * Phase 1 (4 docs = 7 rule reads): Writes system/bootstrap, appConfig/public, users/{uid}, userDirectory/{uid}.
 * Phase 2 (chunked <= 6 docs/batch): Writes all 7 roles, default master lookups, and audit log.
 */
export async function bootstrapFirstAdmin(params: {
  uid: string;
  email: string;
  fullName: string;
  councilName: string;
  councilSubtitle?: string;
  currencySymbol?: string;
}): Promise<void> {
  const coreBatch = writeBatch(db);
  const now = serverTimestamp();

  coreBatch.set(doc(db, 'system', 'bootstrap'), {
    initialized: true,
    adminUid: params.uid,
    createdAt: now,
  });

  coreBatch.set(doc(db, 'appConfig', 'public'), {
    initialized: true,
    councilName: params.councilName.trim().slice(0, 120),
    councilSubtitle: (params.councilSubtitle || 'Local Council Stock & Inventory Office')
      .trim()
      .slice(0, 160),
    currencySymbol: (params.currencySymbol || '$').trim().slice(0, 8),
    currencyPosition: 'before',
    highValueThreshold: 500,
    lowStockAlertDays: 30,
    updatedAt: now,
  });

  coreBatch.set(doc(db, 'users', params.uid), {
    uid: params.uid,
    email: params.email.trim().toLowerCase(),
    fullName: params.fullName.trim().slice(0, 100),
    role: 'administrator',
    departmentId: 'dept_admin',
    departmentName: 'Administration & Secretariat',
    status: 'active',
    isSample: false,
    orgId: 'council',
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  });

  coreBatch.set(doc(db, 'userDirectory', params.uid), {
    uid: params.uid,
    fullName: params.fullName.trim().slice(0, 100),
    role: 'administrator',
    departmentId: 'dept_admin',
    departmentName: 'Administration & Secretariat',
    status: 'active',
    isSample: false,
    orgId: 'council',
    updatedAt: now,
  });

  try {
    await coreBatch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system/bootstrap');
  }

  // Phase 2: Populate roles and master lookups in safe chunked batches
  await ensureDefaultRolesAndLookups();

  await recordAuditLog({
    action: 'SYSTEM_INITIALIZED',
    module: 'administration',
    targetId: params.uid,
    targetLabel: params.councilName,
    details: `Initial Administrator account created for ${params.fullName} (${params.email}).`,
    actorUid: params.uid,
    actorName: params.fullName,
    actorRole: 'administrator',
    isSample: false,
  }).catch(() => undefined);
}

/**
 * Recovers appConfig/public, users/{uid}, userDirectory/{uid}, roles, and lookups
 * without touching system/bootstrap (e.g. when system/bootstrap already exists from a prior session).
 */
export async function recoverOwnerAdminWithoutBootstrap(params: {
  uid: string;
  email: string;
  fullName: string;
  councilName: string;
  councilSubtitle?: string;
  currencySymbol?: string;
  ensurePublicConfig?: boolean;
}): Promise<void> {
  const now = serverTimestamp();
  const batch = writeBatch(db);
  const fullName = params.fullName.trim().slice(0, 100) || 'System Administrator';

  if (params.ensurePublicConfig) {
    batch.set(doc(db, 'appConfig', 'public'), {
      initialized: true,
      councilName: params.councilName.trim().slice(0, 120),
      councilSubtitle: (params.councilSubtitle || 'Local Council Stock & Inventory Office')
        .trim()
        .slice(0, 160),
      currencySymbol: (params.currencySymbol || '$').trim().slice(0, 8),
      currencyPosition: 'before',
      highValueThreshold: 500,
      lowStockAlertDays: 30,
      updatedAt: now,
    });
  }

  batch.set(doc(db, 'users', params.uid), {
    uid: params.uid,
    email: params.email.trim().toLowerCase(),
    fullName,
    role: 'administrator',
    departmentId: 'dept_admin',
    departmentName: 'Administration & Secretariat',
    status: 'active',
    isSample: false,
    orgId: 'council',
    createdAt: now,
    updatedAt: now,
    lastLoginAt: now,
  });

  batch.set(doc(db, 'userDirectory', params.uid), {
    uid: params.uid,
    fullName,
    role: 'administrator',
    departmentId: 'dept_admin',
    departmentName: 'Administration & Secretariat',
    status: 'active',
    isSample: false,
    orgId: 'council',
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}`);
  }

  await ensureDefaultRolesAndLookups();
}

export interface SampleSeedResult {
  itemsCreated: number;
  movementsCreated: number;
  usersCreated: { email: string; role: RoleId; fullName: string; password: string }[];
  userCreateErrors: string[];
}

/**
 * Pre-loads ~30 sample items, costs, 6 months of stock movements, sample requests,
 * alerts, and sample user accounts for each of the 6 non-admin roles.
 */
export async function seedSampleDataset(params: {
  actorUid: string;
  actorName: string;
  samplePassword: string;
  createAuthUsers: boolean;
}): Promise<SampleSeedResult> {
  const now = serverTimestamp();
  const ops: ((batch: WriteBatch) => void)[] = [];
  let movementsCreated = 0;

  // 1. Sample Items & ItemCosts
  for (const item of SAMPLE_ITEMS) {
    ops.push((batch) => {
      batch.set(doc(db, 'items', item.id), {
        id: item.id,
        itemCode: item.itemCode,
        name: item.name,
        categoryId: item.categoryId,
        categoryName: item.categoryName,
        description: item.description,
        unitId: item.unitId,
        unitName: item.unitName,
        currentQty: item.currentQty,
        reorderLevel: item.reorderLevel,
        locationId: item.locationId,
        locationName: item.locationName,
        supplierName: item.supplierName,
        trackExpiry: item.trackExpiry,
        ...(item.expiryDate ? { expiryDate: item.expiryDate } : {}),
        isArchived: false,
        isSample: true,
        orgId: 'council',
        createdByUid: params.actorUid,
        updatedByUid: params.actorUid,
        createdAt: now,
        updatedAt: now,
      });

      batch.set(doc(db, 'itemCosts', item.id), {
        itemId: item.id,
        unitCost: item.unitCost,
        isSample: true,
        orgId: 'council',
        updatedByUid: params.actorUid,
        updatedAt: now,
      });
    });
  }

  // 2. Realistic 6-month stock movements across departments
  const depts = SAMPLE_DEPARTMENTS.map((d) => d.name);
  const movementTemplates: {
    itemIdx: number;
    type: 'stock_in' | 'stock_out' | 'adjustment';
    qty: number;
    daysAgo: number;
    deptIdx: number;
    reason: string;
    ref: string;
  }[] = [
    { itemIdx: 0, type: 'stock_in', qty: 60, daysAgo: 155, deptIdx: 0, reason: 'Quarterly stationery replenishment', ref: 'GRN-2026-011' },
    { itemIdx: 0, type: 'stock_out', qty: -18, daysAgo: 142, deptIdx: 0, reason: 'Council meeting packet printing', ref: 'ISS-2026-019' },
    { itemIdx: 7, type: 'stock_in', qty: 24, daysAgo: 128, deptIdx: 2, reason: 'Hygiene supplies bulk receipt', ref: 'GRN-2026-022' },
    { itemIdx: 19, type: 'stock_out', qty: -12, daysAgo: 118, deptIdx: 3, reason: 'Workstation network upgrade', ref: 'ISS-2026-031' },
    { itemIdx: 2, type: 'stock_out', qty: -6, daysAgo: 96, deptIdx: 1, reason: 'Treasury counter restock', ref: 'ISS-2026-044' },
    { itemIdx: 13, type: 'stock_in', qty: 40, daysAgo: 88, deptIdx: 2, reason: 'Building corridor lighting stock', ref: 'GRN-2026-050' },
    { itemIdx: 13, type: 'stock_out', qty: -14, daysAgo: 74, deptIdx: 2, reason: 'Civic hall lighting replacement', ref: 'ISS-2026-058' },
    { itemIdx: 25, type: 'stock_out', qty: -40, daysAgo: 62, deptIdx: 4, reason: 'Annual public budget forum seating', ref: 'ISS-2026-067' },
    { itemIdx: 25, type: 'stock_in', qty: 40, daysAgo: 58, deptIdx: 4, reason: 'Post-forum hall return to annex', ref: 'GRN-2026-071' },
    { itemIdx: 1, type: 'stock_out', qty: -3, daysAgo: 44, deptIdx: 5, reason: 'Planning permit printer toner swap', ref: 'ISS-2026-082' },
    { itemIdx: 9, type: 'stock_in', qty: 30, daysAgo: 35, deptIdx: 2, reason: 'Janitorial monthly delivery', ref: 'GRN-2026-089' },
    { itemIdx: 8, type: 'stock_out', qty: -9, daysAgo: 24, deptIdx: 0, reason: 'Public reception sanitizer stations', ref: 'ISS-2026-095' },
    { itemIdx: 28, type: 'stock_in', qty: 30, daysAgo: 16, deptIdx: 4, reason: 'Committee hospitality delivery', ref: 'GRN-2026-102' },
    { itemIdx: 28, type: 'stock_out', qty: -8, daysAgo: 9, deptIdx: 4, reason: 'Public consultation workshop', ref: 'ISS-2026-108' },
    { itemIdx: 0, type: 'stock_out', qty: -14, daysAgo: 4, deptIdx: 1, reason: 'Rate billing notice print run', ref: 'ISS-2026-114' },
    { itemIdx: 21, type: 'adjustment', qty: -1, daysAgo: 2, deptIdx: 3, reason: 'Faulty UPS battery unit written off', ref: 'ADJ-2026-007' },
  ];

  movementTemplates.forEach((tpl, idx) => {
    const item = SAMPLE_ITEMS[tpl.itemIdx];
    if (!item) return;
    const d = new Date();
    d.setDate(d.getDate() - tpl.daysAgo);
    const effectiveDate = d.toISOString().slice(0, 10);
    const movId = `smp_mov_${String(idx + 1).padStart(3, '0')}`;
    const prevQty = Math.max(0, item.currentQty - tpl.qty);
    ops.push((batch) => {
      batch.set(doc(db, 'stockMovements', movId), {
        id: movId,
        itemId: item.id,
        itemCode: item.itemCode,
        itemName: item.name,
        movementType: tpl.type,
        quantityChange: tpl.qty,
        previousQty: prevQty,
        newQty: item.currentQty,
        unitName: item.unitName,
        departmentName: depts[tpl.deptIdx],
        ...(tpl.type === 'stock_in' ? { supplierName: item.supplierName } : {}),
        referenceNo: tpl.ref,
        reason: tpl.reason,
        performedByUid: params.actorUid,
        performedByName: params.actorName,
        effectiveDate,
        isSample: true,
        orgId: 'council',
        createdAt: now,
      });
    });
    movementsCreated += 1;
  });

  // 3. Sample Stock Requests for Dashboard pending counts
  const sampleRequests = [
    {
      id: 'smp_req_001',
      requestNo: 'REQ-2026-041',
      departmentId: 'dept_planning',
      departmentName: 'Planning & Compliance',
      status: 'submitted',
      totalEstimatedValue: 185,
      itemCount: 3,
      notes: 'Monthly stationery & laser toner request for permit desk.',
    },
    {
      id: 'smp_req_002',
      requestNo: 'REQ-2026-042',
      departmentId: 'dept_it',
      departmentName: 'IT & Digital Services',
      status: 'section_approved',
      totalEstimatedValue: 640,
      itemCount: 2,
      notes: 'High-value UPS & monitor replacement for Treasury terminals.',
    },
    {
      id: 'smp_req_003',
      requestNo: 'REQ-2026-043',
      departmentId: 'dept_events',
      departmentName: 'Community & Events',
      status: 'secretary_approved',
      totalEstimatedValue: 142,
      itemCount: 4,
      notes: 'Supplies for upcoming Town Hall budget briefing.',
    },
  ];

  for (const req of sampleRequests) {
    ops.push((batch) => {
      batch.set(doc(db, 'stockRequests', req.id), {
        ...req,
        requestedByUid: params.actorUid,
        requestedByName: params.actorName,
        isSample: true,
        orgId: 'council',
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  // 4. Sample Notifications
  const sampleNotifs = [
    {
      id: 'smp_ntf_001',
      title: 'Out of Stock Alert: 3 Items',
      message:
        'Window Envelopes C4, Neutral Floor Cleaner, and 24-Inch IPS Monitor are currently at zero stock.',
      type: 'alert',
      linkModule: 'inventory',
    },
    {
      id: 'smp_ntf_002',
      title: 'Expiring Within 30 Days',
      message:
        '6 items including Hand Sanitizer Gel and First Aid Refill Packs require inspection before expiry.',
      type: 'warning',
      linkModule: 'inventory',
    },
    {
      id: 'smp_ntf_003',
      title: 'Sample Dataset Loaded',
      message:
        '30 council inventory items and role demo records are active. Remove anytime via User Management.',
      type: 'info',
      linkModule: 'admin-users',
    },
  ];

  for (const n of sampleNotifs) {
    ops.push((batch) => {
      batch.set(doc(db, 'notifications', n.id), {
        ...n,
        isRead: false,
        isSample: true,
        orgId: 'council',
        createdAt: now,
      });
    });
  }

  await commitOpsInChunks(ops, 4, 'items/sampleSeed');

  // 5. Optional sample Auth users for testing each of the 6 non-admin roles
  const usersCreated: { email: string; role: RoleId; fullName: string; password: string }[] = [];
  const userCreateErrors: string[] = [];

  if (params.createAuthUsers) {
    for (const tpl of SAMPLE_ROLE_USERS) {
      try {
        const uid = await createSecondaryUserAccount(tpl.email, params.samplePassword);
        const uBatch = writeBatch(db);
        uBatch.set(doc(db, 'users', uid), {
          uid,
          email: tpl.email,
          fullName: tpl.fullName,
          role: tpl.role,
          departmentId: tpl.departmentId,
          departmentName: tpl.departmentName,
          status: 'active',
          isSample: true,
          orgId: 'council',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        uBatch.set(doc(db, 'userDirectory', uid), {
          uid,
          fullName: tpl.fullName,
          role: tpl.role,
          departmentId: tpl.departmentId,
          departmentName: tpl.departmentName,
          status: 'active',
          isSample: true,
          orgId: 'council',
          updatedAt: serverTimestamp(),
        });
        await uBatch.commit();
        usersCreated.push({
          email: tpl.email,
          role: tpl.role,
          fullName: tpl.fullName,
          password: params.samplePassword,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        userCreateErrors.push(`${tpl.email}: ${msg}`);
      }
    }
  }

  await recordAuditLog({
    action: 'SAMPLE_DATA_LOADED',
    module: 'administration',
    details: `Loaded ${SAMPLE_ITEMS.length} sample items, ${movementsCreated} movements, and ${usersCreated.length} role test accounts.`,
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: 'administrator',
    isSample: false,
  });

  return {
    itemsCreated: SAMPLE_ITEMS.length,
    movementsCreated,
    usersCreated,
    userCreateErrors,
  };
}
