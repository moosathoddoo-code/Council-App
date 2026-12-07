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

function serializeAuditValue(val: unknown): string | undefined {
  if (val === undefined || val === null) return undefined;
  const raw = typeof val === 'string' ? val : JSON.stringify(val);
  return raw.slice(0, 500);
}

export async function recordAuditLog(params: {
  action: string;
  module: string;
  targetId?: string;
  targetLabel?: string;
  referenceNo?: string;
  reason?: string;
  previousValues?: unknown;
  newValues?: unknown;
  details: string;
  actorUid: string;
  actorName: string;
  actorRole: RoleId;
  isSample?: boolean;
}): Promise<void> {
  const logId = makeId('aud');
  const prevStr = serializeAuditValue(params.previousValues);
  const nextStr = serializeAuditValue(params.newValues);
  const batch = writeBatch(db);
  batch.set(doc(db, 'auditLogs', logId), {
    id: logId,
    action: params.action.slice(0, 80),
    module: params.module.slice(0, 40),
    ...(params.targetId ? { targetId: params.targetId.slice(0, 80) } : {}),
    ...(params.targetLabel ? { targetLabel: params.targetLabel.slice(0, 160) } : {}),
    ...(params.referenceNo ? { referenceNo: params.referenceNo.slice(0, 64) } : {}),
    ...(params.reason ? { reason: params.reason.slice(0, 240) } : {}),
    ...(prevStr ? { previousValues: prevStr } : {}),
    ...(nextStr ? { newValues: nextStr } : {}),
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
 * Idempotently seeds default roles (including Read-only Auditor) and master lookups
 * (categories, units, departments, locations) whenever any of those collections are empty.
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

export interface SampleSeedResult {
  itemsCreated: number;
  movementsCreated: number;
  usersCreated: { email: string; role: RoleId; fullName: string; password: string }[];
  userCreateErrors: string[];
}

/**
 * Pre-loads sample items, costs, stock movements (strictly satisfying math rules),
 * sample requests, alerts, and optional sample user accounts.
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
    { itemIdx: 25, type: 'stock_out', qty: -40, daysAgo: 62, deptIdx: 0, reason: 'Annual public budget forum seating', ref: 'ISS-2026-067' },
    { itemIdx: 25, type: 'stock_in', qty: 40, daysAgo: 58, deptIdx: 0, reason: 'Post-forum hall return to annex', ref: 'GRN-2026-071' },
    { itemIdx: 1, type: 'stock_out', qty: -3, daysAgo: 44, deptIdx: 1, reason: 'Permit printer toner swap', ref: 'ISS-2026-082' },
    { itemIdx: 9, type: 'stock_in', qty: 30, daysAgo: 35, deptIdx: 2, reason: 'Janitorial monthly delivery', ref: 'GRN-2026-089' },
    { itemIdx: 8, type: 'stock_out', qty: -9, daysAgo: 24, deptIdx: 0, reason: 'Public reception sanitizer stations', ref: 'ISS-2026-095' },
    { itemIdx: 28, type: 'stock_in', qty: 30, daysAgo: 16, deptIdx: 3, reason: 'Committee hospitality delivery', ref: 'GRN-2026-102' },
    { itemIdx: 28, type: 'stock_out', qty: -8, daysAgo: 9, deptIdx: 3, reason: 'Public consultation workshop', ref: 'ISS-2026-108' },
    { itemIdx: 0, type: 'stock_out', qty: -14, daysAgo: 4, deptIdx: 1, reason: 'Fee notice print run', ref: 'ISS-2026-114' },
    { itemIdx: 21, type: 'adjustment', qty: -1, daysAgo: 2, deptIdx: 3, reason: 'Faulty UPS battery unit written off', ref: 'ADJ-2026-007' },
  ];

  movementTemplates.forEach((tpl, idx) => {
    const item = SAMPLE_ITEMS[tpl.itemIdx];
    if (!item) return;
    const d = new Date();
    d.setDate(d.getDate() - tpl.daysAgo);
    const effectiveDate = d.toISOString().slice(0, 10);
    const movId = `smp_mov_${String(idx + 1).padStart(3, '0')}`;
    const prevQty = tpl.qty >= 0
      ? Math.max(0, item.currentQty - tpl.qty)
      : item.currentQty - tpl.qty;
    const newQty = prevQty + tpl.qty;

    ops.push((batch) => {
      batch.set(doc(db, 'stockMovements', movId), {
        id: movId,
        itemId: item.id,
        itemCode: item.itemCode,
        itemName: item.name,
        movementType: tpl.type,
        quantityChange: tpl.qty,
        previousQty: prevQty,
        newQty,
        unitName: item.unitName,
        departmentName: depts[tpl.deptIdx % depts.length],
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

  const sampleRequests = [
    {
      id: 'smp_req_001',
      requestNo: 'REQ-2026-041',
      departmentId: 'Admin',
      departmentName: 'Admin',
      status: 'submitted',
      totalEstimatedValue: 185,
      itemCount: 3,
      itemsSummary: 'A4 Paper, Laser Toner Cartridge',
      notes: 'Monthly stationery & laser toner request for secretariat desk.',
    },
    {
      id: 'smp_req_002',
      requestNo: 'REQ-2026-042',
      departmentId: 'Finance',
      departmentName: 'Finance',
      status: 'section_approved',
      totalEstimatedValue: 640,
      itemCount: 2,
      itemsSummary: 'UPS Unit, Counter Monitor',
      notes: 'Treasury terminal hardware replacement request.',
    },
    {
      id: 'smp_req_003',
      requestNo: 'REQ-2026-043',
      departmentId: 'Municipal',
      departmentName: 'Municipal',
      status: 'secretary_approved',
      totalEstimatedValue: 142,
      itemCount: 4,
      itemsSummary: 'Sanitizer Gel, LED Bulbs, Folders',
      notes: 'Supplies for upcoming island council briefing.',
    },
  ];

  for (const req of sampleRequests) {
    ops.push((batch) => {
      batch.set(doc(db, 'stockRequests', req.id), {
        ...req,
        requestedByUid: params.actorUid,
        requestedByName: params.actorName,
        createdByUid: params.actorUid,
        isSample: true,
        orgId: 'council',
        createdAt: now,
        updatedAt: now,
      });
    });
  }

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
        'Items including Hand Sanitizer Gel and First Aid Refill Packs require inspection before expiry.',
      type: 'warning',
      linkModule: 'inventory',
    },
    {
      id: 'smp_ntf_003',
      title: 'Sample Dataset Loaded',
      message:
        'Sample council inventory items and role demo records are active. Review under Settings.',
      type: 'info',
      linkModule: 'admin-settings',
    },
  ];

  for (const n of sampleNotifs) {
    ops.push((batch) => {
      batch.set(doc(db, 'notifications', n.id), {
        ...n,
        recipientUid: '',
        isRead: false,
        isSample: true,
        orgId: 'council',
        createdAt: now,
      });
    });
  }

  await commitOpsInChunks(ops, 4, 'items/sampleSeed');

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
