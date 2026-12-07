import {
  doc,
  runTransaction,
  serverTimestamp,
  type Transaction,
} from 'firebase/firestore';
import { db } from '@/src/firebase/client';
import type {
  AppNotification,
  InventoryItem,
  StockMovementType as MovementType,
  PurchaseOrder,
  PurchaseOrderLine,
  PurchaseOrderStatus,
  RoleId,
  StockCountRecord,
  StockRequest,
  StockRequestLine,
  StockRequestStatus,
} from '@/src/types/inventory';

export const MAX_VOUCHER_LINES = 6;

export function makeEntityId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function generateIdempotencyKey(operation: string): string {
  const safeOp = operation.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24);
  const rand = Math.random().toString(36).slice(2, 10);
  return `idem_${safeOp}_${Date.now()}_${rand}`;
}

export function generateMovementReference(
  type: 'GRN' | 'ISS' | 'ADJ' | 'TRF' | 'PO' | 'CNT' | 'REQ'
): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const seq = String(Math.floor(1000 + Math.random() * 9000));
  return `${type}-${y}${m}${d}-${seq}`;
}

export interface StockDeltaResult {
  previousQty: number;
  quantityChange: number;
  newQty: number;
}

export function computeStockDelta(
  movementType: MovementType,
  currentQty: number,
  quantityInput: number
): StockDeltaResult {
  if (!Number.isFinite(currentQty) || currentQty < 0) {
    throw new Error('Current stock quantity cannot be negative.');
  }

  if (movementType === 'transfer') {
    return {
      previousQty: currentQty,
      quantityChange: 0,
      newQty: currentQty,
    };
  }

  if (!Number.isFinite(quantityInput)) {
    throw new Error('Quantity must be a valid finite number.');
  }

  if (movementType === 'initial') {
    if (quantityInput <= 0) {
      throw new Error('Opening stock quantity must be greater than zero.');
    }
    return {
      previousQty: 0,
      quantityChange: quantityInput,
      newQty: quantityInput,
    };
  }

  if (movementType === 'stock_in') {
    if (quantityInput <= 0) {
      throw new Error('Stock-in quantity must be greater than zero.');
    }
    return {
      previousQty: currentQty,
      quantityChange: quantityInput,
      newQty: currentQty + quantityInput,
    };
  }

  if (movementType === 'stock_out') {
    if (quantityInput <= 0) {
      throw new Error('Stock-out quantity must be greater than zero.');
    }
    if (quantityInput > currentQty) {
      throw new Error(
        `Insufficient stock: requested ${quantityInput}, but only ${currentQty} available.`
      );
    }
    return {
      previousQty: currentQty,
      quantityChange: -quantityInput,
      newQty: currentQty - quantityInput,
    };
  }

  // adjustment: quantityInput represents target counted quantity (>= 0)
  if (quantityInput < 0) {
    throw new Error('Counted/adjusted stock quantity cannot be negative.');
  }
  const delta = quantityInput - currentQty;
  if (delta === 0) {
    throw new Error('No quantity variance detected for adjustment.');
  }
  return {
    previousQty: currentQty,
    quantityChange: delta,
    newQty: quantityInput,
  };
}

export function calculatePoLineProgress(
  orderedQty: number,
  alreadyReceivedQty: number,
  receiveNowQty: number
): { nextReceivedQty: number; outstandingQty: number } {
  if (!Number.isFinite(receiveNowQty) || receiveNowQty <= 0) {
    throw new Error('Received quantity must be greater than zero.');
  }
  const nextReceivedQty = alreadyReceivedQty + receiveNowQty;
  if (nextReceivedQty > orderedQty) {
    throw new Error(
      `Over-delivery blocked: remaining outstanding quantity is ${Math.max(0, orderedQty - alreadyReceivedQty)}.`
    );
  }
  return {
    nextReceivedQty,
    outstandingQty: orderedQty - nextReceivedQty,
  };
}

export function derivePoStatus(
  lines: PurchaseOrderLine[],
  fallbackStatus: PurchaseOrderStatus = 'ordered'
): PurchaseOrderStatus {
  const totalOrdered = lines.reduce((sum, l) => sum + l.orderedQty, 0);
  const totalReceived = lines.reduce((sum, l) => sum + l.receivedQty, 0);
  if (totalReceived <= 0) return fallbackStatus;
  if (totalReceived >= totalOrdered) return 'received';
  return 'partially_received';
}

export function deriveRequestFulfillmentStatus(
  lines: StockRequestLine[]
): StockRequestStatus {
  if (lines.length === 0) return 'completed';
  const totalReq = lines.reduce((sum, l) => sum + l.requestedQty, 0);
  const totalIss = lines.reduce((sum, l) => sum + l.issuedQty, 0);
  if (totalIss <= 0) return 'approved';
  if (totalIss >= totalReq) return 'completed';
  return 'partially_issued';
}

export function shouldTriggerLowStockNotification(
  previousQty: number,
  newQty: number,
  reorderLevel: number,
  existingNotifications: AppNotification[],
  itemId: string
): 'out_of_stock' | 'low_stock' | null {
  const hasActiveAlert = existingNotifications.some(
    (n) => !n.isRead && n.targetId === itemId && (n.type === 'alert' || n.type === 'warning')
  );
  if (hasActiveAlert) return null;

  if (newQty === 0 && previousQty > 0) {
    return 'out_of_stock';
  }
  const threshold = Math.max(reorderLevel, 5);
  if (newQty > 0 && newQty < threshold && previousQty >= threshold) {
    return 'low_stock';
  }
  return null;
}

function assertNoDuplicateLineItems(itemIds: string[]): void {
  const seen = new Set<string>();
  for (const id of itemIds) {
    if (seen.has(id)) {
      throw new Error(
        'Duplicate item found in the same voucher. Combine quantities onto a single line.'
      );
    }
    seen.add(id);
  }
}

async function assertAndReserveIdempotencyKey(
  tx: Transaction,
  idempotencyKey: string | undefined,
  operation: string,
  uid: string
): Promise<string | null> {
  if (!idempotencyKey) return null;
  const cleanKey = idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const ref = doc(db, 'idempotencyKeys', cleanKey);
  const snap = await tx.get(ref);
  if (snap.exists()) {
    throw new Error('This submission was already processed. Duplicate transaction prevented.');
  }
  return cleanKey;
}

export interface CreateItemTransactionParams {
  itemId: string;
  itemCode: string;
  name: string;
  categoryId: string;
  categoryName: string;
  description?: string;
  unitId: string;
  unitName: string;
  initialQty: number;
  reorderLevel: number;
  locationId: string;
  locationName: string;
  supplierId?: string;
  supplierName?: string;
  poNumber: string;
  poFileName: string;
  poStoragePath?: string;
  poFileUrl?: string;
  poMimeType?: string;
  poFileSize?: number;
  poFileDataUrl?: string;
  trackExpiry: boolean;
  expiryDate?: string;
  photoUrl?: string;
  photoStoragePath?: string;
  unitCost?: number;
  saveUnitCost: boolean;
  actorUid: string;
  actorName: string;
  actorRole: RoleId;
  idempotencyKey?: string;
}

export async function createItemWithInitialStock(
  params: CreateItemTransactionParams
): Promise<{ itemId: string; movementId?: string }> {
  if (params.initialQty < 0 || !Number.isFinite(params.initialQty)) {
    throw new Error('Opening quantity must be zero or a positive number.');
  }
  if (!params.poNumber.trim()) {
    throw new Error('PO Number is mandatory when registering a new item.');
  }
  if (!params.poFileName.trim() || (!params.poFileUrl && !params.poFileDataUrl)) {
    throw new Error('Uploading a PO document is mandatory when registering a new item.');
  }

  const movId = params.initialQty > 0 ? makeEntityId('mov') : undefined;
  const audId = makeEntityId('aud');

  await runTransaction(db, async (tx) => {
    const reservedKey = await assertAndReserveIdempotencyKey(
      tx,
      params.idempotencyKey,
      'create_item',
      params.actorUid
    );

    const itemRef = doc(db, 'items', params.itemId);
    const existingSnap = await tx.get(itemRef);
    if (existingSnap.exists()) {
      throw new Error('An item record with this ID already exists.');
    }

    const now = serverTimestamp();

    if (reservedKey) {
      tx.set(doc(db, 'idempotencyKeys', reservedKey), {
        id: reservedKey,
        operation: 'create_item',
        createdByUid: params.actorUid,
        orgId: 'council',
        createdAt: now,
      });
    }

    const itemPayload: Record<string, unknown> = {
      id: params.itemId,
      itemCode: params.itemCode.trim().toUpperCase(),
      name: params.name.trim(),
      categoryId: params.categoryId,
      categoryName: params.categoryName,
      description: params.description?.trim() || '',
      unitId: params.unitId,
      unitName: params.unitName,
      currentQty: params.initialQty,
      reorderLevel: params.reorderLevel,
      locationId: params.locationId,
      locationName: params.locationName,
      supplierName: params.supplierName?.trim() || '',
      poNumber: params.poNumber.trim(),
      poFileName: params.poFileName,
      trackExpiry: params.trackExpiry,
      isArchived: false,
      isSample: false,
      orgId: 'council',
      createdByUid: params.actorUid,
      updatedByUid: params.actorUid,
      createdAt: now,
      updatedAt: now,
    };

    if (params.supplierId) itemPayload.supplierId = params.supplierId;
    if (params.poStoragePath) itemPayload.poStoragePath = params.poStoragePath;
    if (params.poFileUrl) itemPayload.poFileUrl = params.poFileUrl;
    if (params.poMimeType) itemPayload.poMimeType = params.poMimeType;
    if (typeof params.poFileSize === 'number') itemPayload.poFileSize = params.poFileSize;
    if (params.poFileDataUrl) itemPayload.poFileDataUrl = params.poFileDataUrl;
    if (params.trackExpiry && params.expiryDate) itemPayload.expiryDate = params.expiryDate;
    if (params.photoUrl) itemPayload.photoUrl = params.photoUrl;
    if (params.photoStoragePath) itemPayload.photoStoragePath = params.photoStoragePath;
    if (movId) itemPayload.lastMovementId = movId;

    tx.set(itemRef, itemPayload);

    if (params.saveUnitCost && typeof params.unitCost === 'number' && params.unitCost >= 0) {
      tx.set(doc(db, 'itemCosts', params.itemId), {
        itemId: params.itemId,
        unitCost: params.unitCost,
        isSample: false,
        orgId: 'council',
        updatedByUid: params.actorUid,
        updatedAt: now,
      });
    }

    if (movId && params.initialQty > 0) {
      tx.set(doc(db, 'stockMovements', movId), {
        id: movId,
        itemId: params.itemId,
        itemCode: params.itemCode.trim().toUpperCase(),
        itemName: params.name.trim(),
        movementType: 'initial',
        quantityChange: params.initialQty,
        previousQty: 0,
        newQty: params.initialQty,
        unitName: params.unitName,
        supplierName: params.supplierName?.trim() || 'Opening Stock',
        referenceNo: params.poNumber.trim(),
        reason: 'Initial opening stock balance on item creation',
        performedByUid: params.actorUid,
        performedByName: params.actorName,
        effectiveDate: new Date().toISOString().slice(0, 10),
        poStatus: 'uploaded',
        poNumber: params.poNumber.trim(),
        poFileName: params.poFileName,
        ...(params.poStoragePath ? { poStoragePath: params.poStoragePath } : {}),
        ...(params.poFileUrl ? { poFileUrl: params.poFileUrl } : {}),
        ...(params.poMimeType ? { poMimeType: params.poMimeType } : {}),
        ...(typeof params.poFileSize === 'number' ? { poFileSize: params.poFileSize } : {}),
        ...(params.poFileDataUrl ? { poFileDataUrl: params.poFileDataUrl } : {}),
        idempotencyKey: reservedKey ?? movId,
        isSample: false,
        orgId: 'council',
        createdAt: now,
      });
    }

    tx.set(doc(db, 'auditLogs', audId), {
      id: audId,
      action: 'ITEM_CREATED',
      module: 'inventory',
      targetId: params.itemId,
      targetLabel: `${params.itemCode.trim().toUpperCase()} — ${params.name.trim()}`,
      referenceNo: params.poNumber.trim(),
      details: `Created item ${params.name.trim()} (${params.itemCode.trim().toUpperCase()}) with opening qty ${params.initialQty} and PO ${params.poNumber.trim()}.`,
      newValues: JSON.stringify({
        itemCode: params.itemCode.trim().toUpperCase(),
        qty: params.initialQty,
        poNumber: params.poNumber.trim(),
      }).slice(0, 500),
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });
  });

  return { itemId: params.itemId, movementId: movId };
}

export interface StockInLineInput {
  itemId: string;
  quantity: number;
  unitCost?: number;
  expiryDate?: string;
}

export interface ExecuteStockInParams {
  lines: StockInLineInput[];
  supplierName: string;
  supplierId?: string;
  referenceNo: string;
  effectiveDate: string;
  notes?: string;
  poStatus: 'uploaded' | 'pending';
  poNumber?: string;
  poFileName?: string;
  poStoragePath?: string;
  poFileUrl?: string;
  poMimeType?: string;
  poFileSize?: number;
  poFileDataUrl?: string;
  purchaseOrderId?: string;
  updateItemCosts: boolean;
  actorUid: string;
  actorName: string;
  actorRole: RoleId;
  idempotencyKey: string;
}

export async function executeStockInTransaction(
  params: ExecuteStockInParams
): Promise<{ referenceNo: string; movementIds: string[] }> {
  if (params.lines.length === 0) {
    throw new Error('Add at least one item to record Stock In.');
  }
  if (params.lines.length > MAX_VOUCHER_LINES) {
    throw new Error(
      `For atomic ledger integrity, a single Stock In voucher may contain at most ${MAX_VOUCHER_LINES} item lines.`
    );
  }
  assertNoDuplicateLineItems(params.lines.map((l) => l.itemId));

  if (params.poStatus === 'uploaded' && !params.poFileName) {
    throw new Error('Attach the PO document or mark PO Status as Pending.');
  }

  const refNo = params.referenceNo.trim() || generateMovementReference('GRN');
  const movementIds: string[] = [];

  await runTransaction(db, async (tx) => {
    const reservedKey = await assertAndReserveIdempotencyKey(
      tx,
      params.idempotencyKey,
      'stock_in',
      params.actorUid
    );

    // Phase 1: ALL READS FIRST
    const itemSnaps = await Promise.all(
      params.lines.map((line) => tx.get(doc(db, 'items', line.itemId)))
    );
    const poRef = params.purchaseOrderId
      ? doc(db, 'purchaseOrders', params.purchaseOrderId)
      : null;
    const poSnap = poRef ? await tx.get(poRef) : null;

    const prepared = params.lines.map((line, idx) => {
      const snap = itemSnaps[idx];
      if (!snap.exists()) {
        throw new Error(`Item (${line.itemId}) was not found.`);
      }
      const item = snap.data() as InventoryItem;
      if (item.isArchived) {
        throw new Error(`Item "${item.name}" is archived and cannot receive stock.`);
      }
      const delta = computeStockDelta('stock_in', item.currentQty, line.quantity);
      const movId = makeEntityId('mov');
      movementIds.push(movId);
      return { line, item, delta, movId };
    });

    let updatedPoData: {
      lines: PurchaseOrderLine[];
      totalReceivedQty: number;
      status: PurchaseOrderStatus;
    } | null = null;

    if (poSnap) {
      if (!poSnap.exists()) {
        throw new Error('Selected Purchase Order was not found.');
      }
      const po = poSnap.data() as PurchaseOrder;
      if (po.status === 'cancelled' || po.status === 'received') {
        throw new Error(`Purchase Order ${po.poNumber} is already ${po.status}.`);
      }
      const nextLines = po.lines.map((poLine) => {
        const match = prepared.find((p) => p.line.itemId === poLine.itemId);
        if (!match) return poLine;
        const progress = calculatePoLineProgress(
          poLine.orderedQty,
          poLine.receivedQty,
          match.line.quantity
        );
        return {
          ...poLine,
          receivedQty: progress.nextReceivedQty,
          outstandingQty: progress.outstandingQty,
        };
      });
      updatedPoData = {
        lines: nextLines,
        totalReceivedQty: nextLines.reduce((sum, l) => sum + l.receivedQty, 0),
        status: derivePoStatus(nextLines, po.status),
      };
    }

    // Phase 2: ATOMIC WRITES
    const now = serverTimestamp();

    if (reservedKey) {
      tx.set(doc(db, 'idempotencyKeys', reservedKey), {
        id: reservedKey,
        operation: 'stock_in',
        createdByUid: params.actorUid,
        orgId: 'council',
        createdAt: now,
      });
    }

    for (const entry of prepared) {
      const { line, item, delta, movId } = entry;
      const itemUpdates: Record<string, unknown> = {
        currentQty: delta.newQty,
        lastMovementId: movId,
        updatedByUid: params.actorUid,
        updatedAt: now,
      };
      if (params.supplierName.trim()) {
        itemUpdates.supplierName = params.supplierName.trim();
      }
      if (params.supplierId) {
        itemUpdates.supplierId = params.supplierId;
      }
      if (item.trackExpiry && line.expiryDate) {
        itemUpdates.expiryDate = line.expiryDate;
      }

      tx.update(doc(db, 'items', item.id), itemUpdates);

      tx.set(doc(db, 'stockMovements', movId), {
        id: movId,
        itemId: item.id,
        itemCode: item.itemCode,
        itemName: item.name,
        movementType: 'stock_in',
        quantityChange: delta.quantityChange,
        previousQty: delta.previousQty,
        newQty: delta.newQty,
        unitName: item.unitName,
        supplierName: params.supplierName.trim() || 'Council Supplier',
        referenceNo: refNo,
        ...(params.purchaseOrderId ? { purchaseOrderId: params.purchaseOrderId } : {}),
        idempotencyKey: reservedKey ?? movId,
        reason: `Stock received from ${params.supplierName.trim() || 'Supplier'}`,
        ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
        performedByUid: params.actorUid,
        performedByName: params.actorName,
        effectiveDate: params.effectiveDate,
        poStatus: params.poStatus,
        ...(params.poNumber?.trim() ? { poNumber: params.poNumber.trim() } : {}),
        ...(params.poStatus === 'uploaded' && params.poFileName
          ? {
              poFileName: params.poFileName,
              ...(params.poStoragePath ? { poStoragePath: params.poStoragePath } : {}),
              ...(params.poFileUrl ? { poFileUrl: params.poFileUrl } : {}),
              ...(params.poMimeType ? { poMimeType: params.poMimeType } : {}),
              ...(typeof params.poFileSize === 'number' ? { poFileSize: params.poFileSize } : {}),
              ...(params.poFileDataUrl ? { poFileDataUrl: params.poFileDataUrl } : {}),
            }
          : {}),
        isSample: false,
        orgId: 'council',
        createdAt: now,
      });

      if (params.updateItemCosts && typeof line.unitCost === 'number' && line.unitCost >= 0) {
        tx.set(doc(db, 'itemCosts', item.id), {
          itemId: item.id,
          unitCost: line.unitCost,
          isSample: false,
          orgId: 'council',
          updatedByUid: params.actorUid,
          updatedAt: now,
        });
      }
    }

    if (poRef && updatedPoData) {
      tx.update(poRef, {
        lines: updatedPoData.lines,
        totalReceivedQty: updatedPoData.totalReceivedQty,
        status: updatedPoData.status,
        updatedAt: now,
      });
    }

    const audId = makeEntityId('aud');
    tx.set(doc(db, 'auditLogs', audId), {
      id: audId,
      action: 'STOCK_IN_RECORDED',
      module: 'stockIn',
      targetLabel: refNo,
      referenceNo: refNo,
      details: `Recorded Stock In (${refNo}) for ${prepared.length} item(s) from ${params.supplierName.trim() || 'Supplier'} (PO: ${params.poStatus}).`,
      newValues: JSON.stringify(
        prepared.map((p) => ({
          item: p.item.itemCode,
          prev: p.delta.previousQty,
          added: p.delta.quantityChange,
          next: p.delta.newQty,
        }))
      ).slice(0, 500),
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });
  });

  return { referenceNo: refNo, movementIds };
}

export interface StockOutLineInput {
  itemId: string;
  quantity: number;
}

export interface ExecuteStockOutParams {
  lines: StockOutLineInput[];
  departmentName: string;
  givenByName: string;
  takenByName: string;
  referenceNo: string;
  effectiveDate: string;
  reason: string;
  notes?: string;
  requestId?: string;
  existingNotifications: AppNotification[];
  actorUid: string;
  actorName: string;
  actorRole: RoleId;
  idempotencyKey: string;
}

export async function executeStockOutTransaction(
  params: ExecuteStockOutParams
): Promise<{ referenceNo: string; movementIds: string[] }> {
  if (params.lines.length === 0) {
    throw new Error('Add at least one item to issue.');
  }
  if (params.lines.length > MAX_VOUCHER_LINES) {
    throw new Error(
      `For atomic ledger integrity, a single Stock Out voucher may contain at most ${MAX_VOUCHER_LINES} item lines.`
    );
  }
  assertNoDuplicateLineItems(params.lines.map((l) => l.itemId));

  if (!params.givenByName.trim() || !params.takenByName.trim()) {
    throw new Error('Both "Given By" and "Taken By" officers are required.');
  }
  if (!params.departmentName.trim()) {
    throw new Error('Receiving department is required.');
  }

  const refNo = params.referenceNo.trim() || generateMovementReference('ISS');
  const movementIds: string[] = [];

  await runTransaction(db, async (tx) => {
    const reservedKey = await assertAndReserveIdempotencyKey(
      tx,
      params.idempotencyKey,
      'stock_out',
      params.actorUid
    );

    // Phase 1: ALL READS
    const itemSnaps = await Promise.all(
      params.lines.map((l) => tx.get(doc(db, 'items', l.itemId)))
    );
    const reqRef = params.requestId ? doc(db, 'stockRequests', params.requestId) : null;
    const reqSnap = reqRef ? await tx.get(reqRef) : null;

    const prepared = params.lines.map((line, idx) => {
      const snap = itemSnaps[idx];
      if (!snap.exists()) {
        throw new Error(`Item (${line.itemId}) was not found.`);
      }
      const item = snap.data() as InventoryItem;
      if (item.isArchived) {
        throw new Error(`Item "${item.name}" is archived and cannot be issued.`);
      }
      const delta = computeStockDelta('stock_out', item.currentQty, line.quantity);
      const movId = makeEntityId('mov');
      movementIds.push(movId);
      return { line, item, delta, movId };
    });

    let updatedReqPayload: {
      lines: StockRequestLine[];
      totalIssuedQty: number;
      status: StockRequestStatus;
      approvalHistory: StockRequest['approvalHistory'];
    } | null = null;

    if (reqSnap) {
      if (!reqSnap.exists()) {
        throw new Error('Linked Stock Request was not found.');
      }
      const req = reqSnap.data() as StockRequest;
      if (
        req.status !== 'approved' &&
        req.status !== 'president_approved' &&
        req.status !== 'secretary_approved' &&
        req.status !== 'partially_issued'
      ) {
        throw new Error(
          `Request ${req.requestNo} cannot be issued while status is "${req.status}".`
        );
      }
      const currentLines = req.lines ?? [];
      if (currentLines.length > 0) {
        const nextLines = currentLines.map((rl) => {
          const match = prepared.find((p) => p.line.itemId === rl.itemId);
          if (!match) return rl;
          const remaining = Math.max(0, rl.requestedQty - rl.issuedQty);
          if (match.line.quantity > remaining) {
            throw new Error(
              `Cannot issue ${match.line.quantity} of ${rl.itemName}; remaining requested quantity is ${remaining}.`
            );
          }
          return {
            ...rl,
            issuedQty: rl.issuedQty + match.line.quantity,
          };
        });
        const nextStatus = deriveRequestFulfillmentStatus(nextLines);
        updatedReqPayload = {
          lines: nextLines,
          totalIssuedQty: nextLines.reduce((sum, l) => sum + l.issuedQty, 0),
          status: nextStatus,
          approvalHistory: [
            ...(req.approvalHistory ?? []),
            {
              action: nextStatus === 'completed' ? 'issued_complete' : 'issued_partial',
              fromStatus: req.status,
              toStatus: nextStatus,
              actorUid: params.actorUid,
              actorName: params.actorName,
              actorRole: params.actorRole,
              comment: `Issued via ${refNo} to ${params.takenByName.trim()}`,
              timestampIso: new Date().toISOString(),
            },
          ],
        };
      }
    }

    // Phase 2: WRITES
    const now = serverTimestamp();

    if (reservedKey) {
      tx.set(doc(db, 'idempotencyKeys', reservedKey), {
        id: reservedKey,
        operation: 'stock_out',
        createdByUid: params.actorUid,
        orgId: 'council',
        createdAt: now,
      });
    }

    for (const entry of prepared) {
      const { item, delta, movId } = entry;
      tx.update(doc(db, 'items', item.id), {
        currentQty: delta.newQty,
        lastMovementId: movId,
        updatedByUid: params.actorUid,
        updatedAt: now,
      });

      tx.set(doc(db, 'stockMovements', movId), {
        id: movId,
        itemId: item.id,
        itemCode: item.itemCode,
        itemName: item.name,
        movementType: 'stock_out',
        quantityChange: delta.quantityChange,
        previousQty: delta.previousQty,
        newQty: delta.newQty,
        unitName: item.unitName,
        departmentName: params.departmentName.trim(),
        recipientName: params.takenByName.trim(),
        referenceNo: refNo,
        ...(params.requestId ? { requestId: params.requestId } : {}),
        idempotencyKey: reservedKey ?? movId,
        reason: params.reason.trim() || 'Departmental stock issue',
        ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
        performedByUid: params.actorUid,
        performedByName: params.givenByName.trim(),
        effectiveDate: params.effectiveDate,
        isSample: false,
        orgId: 'council',
        createdAt: now,
      });

      const alertKind = shouldTriggerLowStockNotification(
        delta.previousQty,
        delta.newQty,
        item.reorderLevel,
        params.existingNotifications,
        item.id
      );
      if (alertKind) {
        const ntfId = makeEntityId('ntf');
        tx.set(doc(db, 'notifications', ntfId), {
          id: ntfId,
          recipientUid: '',
          title:
            alertKind === 'out_of_stock'
              ? `Out of Stock: ${item.name}`
              : `Low Stock Alert: ${item.name}`,
          message:
            alertKind === 'out_of_stock'
              ? `${item.itemCode} reached 0 ${item.unitName} after issue ${refNo}.`
              : `${item.itemCode} dropped to ${delta.newQty} ${item.unitName} (below threshold).`,
          type: alertKind === 'out_of_stock' ? 'alert' : 'warning',
          linkModule: 'inventory',
          targetId: item.id,
          isRead: false,
          isSample: false,
          orgId: 'council',
          createdAt: now,
        });
      }
    }

    if (reqRef && updatedReqPayload) {
      tx.update(reqRef, {
        lines: updatedReqPayload.lines,
        totalIssuedQty: updatedReqPayload.totalIssuedQty,
        status: updatedReqPayload.status,
        approvalHistory: updatedReqPayload.approvalHistory,
        updatedAt: now,
      });
    }

    const audId = makeEntityId('aud');
    tx.set(doc(db, 'auditLogs', audId), {
      id: audId,
      action: 'STOCK_OUT_ISSUED',
      module: 'stockOut',
      targetLabel: refNo,
      referenceNo: refNo,
      reason: params.reason.trim(),
      details: `Issued ${prepared.length} item(s) to ${params.departmentName} (Given by: ${params.givenByName.trim()}, Taken by: ${params.takenByName.trim()}, Ref: ${refNo}).`,
      newValues: JSON.stringify(
        prepared.map((p) => ({
          item: p.item.itemCode,
          prev: p.delta.previousQty,
          issued: Math.abs(p.delta.quantityChange),
          next: p.delta.newQty,
        }))
      ).slice(0, 500),
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });
  });

  return { referenceNo: refNo, movementIds };
}

export async function executeStockTransferTransaction(params: {
  itemId: string;
  toLocationId: string;
  toLocationName: string;
  reason: string;
  notes?: string;
  referenceNo?: string;
  effectiveDate: string;
  actorUid: string;
  actorName: string;
  actorRole: RoleId;
  idempotencyKey: string;
}): Promise<{ referenceNo: string; movementId: string }> {
  const refNo = params.referenceNo?.trim() || generateMovementReference('TRF');
  const movId = makeEntityId('mov');

  await runTransaction(db, async (tx) => {
    const reservedKey = await assertAndReserveIdempotencyKey(
      tx,
      params.idempotencyKey,
      'stock_transfer',
      params.actorUid
    );

    const itemRef = doc(db, 'items', params.itemId);
    const snap = await tx.get(itemRef);
    if (!snap.exists()) throw new Error('Item not found.');
    const item = snap.data() as InventoryItem;
    if (item.isArchived) throw new Error('Archived items cannot be transferred.');
    if (item.locationId === params.toLocationId) {
      throw new Error('Destination location must differ from current storage location.');
    }

    const now = serverTimestamp();

    if (reservedKey) {
      tx.set(doc(db, 'idempotencyKeys', reservedKey), {
        id: reservedKey,
        operation: 'stock_transfer',
        createdByUid: params.actorUid,
        orgId: 'council',
        createdAt: now,
      });
    }

    tx.update(itemRef, {
      locationId: params.toLocationId,
      locationName: params.toLocationName,
      lastMovementId: movId,
      updatedByUid: params.actorUid,
      updatedAt: now,
    });

    tx.set(doc(db, 'stockMovements', movId), {
      id: movId,
      itemId: item.id,
      itemCode: item.itemCode,
      itemName: item.name,
      movementType: 'transfer',
      quantityChange: 0,
      previousQty: item.currentQty,
      newQty: item.currentQty,
      unitName: item.unitName,
      fromLocationId: item.locationId,
      fromLocationName: item.locationName,
      toLocationId: params.toLocationId,
      toLocationName: params.toLocationName,
      referenceNo: refNo,
      idempotencyKey: reservedKey ?? movId,
      reason: params.reason.trim() || `Location transfer to ${params.toLocationName}`,
      ...(params.notes?.trim() ? { notes: params.notes.trim() } : {}),
      performedByUid: params.actorUid,
      performedByName: params.actorName,
      effectiveDate: params.effectiveDate,
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });

    const audId = makeEntityId('aud');
    tx.set(doc(db, 'auditLogs', audId), {
      id: audId,
      action: 'STOCK_TRANSFERRED',
      module: 'stockCount',
      targetId: item.id,
      targetLabel: `${item.itemCode} — ${item.name}`,
      referenceNo: refNo,
      reason: params.reason.trim(),
      previousValues: JSON.stringify({ location: item.locationName }).slice(0, 500),
      newValues: JSON.stringify({ location: params.toLocationName }).slice(0, 500),
      details: `Transferred ${item.name} (${item.itemCode}) from ${item.locationName} to ${params.toLocationName} (Qty: ${item.currentQty}).`,
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });
  });

  return { referenceNo: refNo, movementId: movId };
}

export async function approveStockCountTransaction(params: {
  countId: string;
  actorUid: string;
  actorName: string;
  actorRole: RoleId;
  idempotencyKey: string;
}): Promise<{ adjustedCount: number }> {
  let adjustedCount = 0;

  await runTransaction(db, async (tx) => {
    const reservedKey = await assertAndReserveIdempotencyKey(
      tx,
      params.idempotencyKey,
      'stock_count_approve',
      params.actorUid
    );

    const countRef = doc(db, 'stockCounts', params.countId);
    const countSnap = await tx.get(countRef);
    if (!countSnap.exists()) throw new Error('Stock count record not found.');
    const countDoc = countSnap.data() as StockCountRecord;
    if (countDoc.status !== 'pending_approval' && countDoc.status !== 'draft') {
      throw new Error(`Stock count ${countDoc.countNo} is already ${countDoc.status}.`);
    }

    const varianceLines = countDoc.lines.filter((l) => l.countedQty !== l.expectedQty);
    if (varianceLines.length > MAX_VOUCHER_LINES) {
      throw new Error(
        `A single atomic Stock Count approval supports up to ${MAX_VOUCHER_LINES} variance lines. Split larger counts by bin or shelf.`
      );
    }

    const itemSnaps = await Promise.all(
      varianceLines.map((l) => tx.get(doc(db, 'items', l.itemId)))
    );

    const prepared = varianceLines.map((line, idx) => {
      const snap = itemSnaps[idx];
      if (!snap.exists()) throw new Error(`Item ${line.itemName} not found.`);
      const item = snap.data() as InventoryItem;
      const delta = computeStockDelta('adjustment', item.currentQty, line.countedQty);
      const movId = makeEntityId('mov');
      return { line, item, delta, movId };
    });

    const now = serverTimestamp();

    if (reservedKey) {
      tx.set(doc(db, 'idempotencyKeys', reservedKey), {
        id: reservedKey,
        operation: 'stock_count_approve',
        createdByUid: params.actorUid,
        orgId: 'council',
        createdAt: now,
      });
    }

    for (const entry of prepared) {
      tx.update(doc(db, 'items', entry.item.id), {
        currentQty: entry.delta.newQty,
        lastMovementId: entry.movId,
        updatedByUid: params.actorUid,
        updatedAt: now,
      });

      tx.set(doc(db, 'stockMovements', entry.movId), {
        id: entry.movId,
        itemId: entry.item.id,
        itemCode: entry.item.itemCode,
        itemName: entry.item.name,
        movementType: 'adjustment',
        quantityChange: entry.delta.quantityChange,
        previousQty: entry.delta.previousQty,
        newQty: entry.delta.newQty,
        unitName: entry.item.unitName,
        referenceNo: countDoc.countNo,
        stockCountId: countDoc.id,
        idempotencyKey: reservedKey ?? entry.movId,
        reason: entry.line.reason?.trim() || `Physical stock count (${countDoc.countNo})`,
        performedByUid: params.actorUid,
        performedByName: params.actorName,
        effectiveDate: countDoc.countDate,
        isSample: false,
        orgId: 'council',
        createdAt: now,
      });
    }

    tx.update(countRef, {
      status: 'approved',
      approvedByUid: params.actorUid,
      approvedByName: params.actorName,
      approvedAtIso: new Date().toISOString(),
      updatedAt: now,
    });

    const audId = makeEntityId('aud');
    tx.set(doc(db, 'auditLogs', audId), {
      id: audId,
      action: 'STOCK_COUNT_APPROVED',
      module: 'stockCount',
      targetId: countDoc.id,
      targetLabel: countDoc.countNo,
      referenceNo: countDoc.countNo,
      details: `Approved stock count ${countDoc.countNo} (${countDoc.locationName}) applying ${prepared.length} inventory adjustment(s).`,
      newValues: JSON.stringify(
        prepared.map((p) => ({
          item: p.item.itemCode,
          prev: p.delta.previousQty,
          counted: p.delta.newQty,
          diff: p.delta.quantityChange,
        }))
      ).slice(0, 500),
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      isSample: false,
      orgId: 'council',
      createdAt: now,
    });

    adjustedCount = prepared.length;
  });

  return { adjustedCount };
}
