import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/firebase/client', () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  FIREBASE_PROJECT_ID: 'test-project',
}));

import {
  calculatePoLineProgress,
  computeStockDelta,
  derivePoStatus,
  deriveRequestFulfillmentStatus,
  MAX_VOUCHER_LINES,
  shouldTriggerLowStockNotification,
} from '@/src/firebase/stockService';
import type { AppNotification, PurchaseOrderLine, StockRequestLine } from '@/src/types/inventory';

describe('Atomic Stock Ledger Math & Integrity Guards', () => {
  it('computes initial, stock_in, stock_out, adjustment, and transfer deltas accurately', () => {
    expect(computeStockDelta('initial', 0, 25)).toEqual({
      previousQty: 0,
      quantityChange: 25,
      newQty: 25,
    });

    expect(computeStockDelta('stock_in', 10, 15)).toEqual({
      previousQty: 10,
      quantityChange: 15,
      newQty: 25,
    });

    expect(computeStockDelta('stock_out', 10, 4)).toEqual({
      previousQty: 10,
      quantityChange: -4,
      newQty: 6,
    });

    expect(computeStockDelta('adjustment', 12, 9)).toEqual({
      previousQty: 12,
      quantityChange: -3,
      newQty: 9,
    });

    expect(computeStockDelta('transfer', 18, 0)).toEqual({
      previousQty: 18,
      quantityChange: 0,
      newQty: 18,
    });
  });

  it('prevents negative stock issuance and invalid zero-variance adjustments', () => {
    expect(() => computeStockDelta('stock_out', 5, 6)).toThrow(/Insufficient stock/i);
    expect(() => computeStockDelta('stock_in', 5, 0)).toThrow(/greater than zero/i);
    expect(() => computeStockDelta('adjustment', 10, 10)).toThrow(/No quantity variance/i);
  });

  it('tracks Purchase Order line partial & full receiving and blocks over-delivery', () => {
    expect(calculatePoLineProgress(20, 5, 10)).toEqual({
      nextReceivedQty: 15,
      outstandingQty: 5,
    });
    expect(() => calculatePoLineProgress(20, 15, 6)).toThrow(/Over-delivery blocked/i);

    const partialLines: PurchaseOrderLine[] = [
      {
        itemId: 'i1',
        itemCode: 'OFF-001',
        itemName: 'A4 Paper',
        unitName: 'Ream',
        orderedQty: 10,
        receivedQty: 4,
        unitCost: 85,
      },
    ];
    expect(derivePoStatus(partialLines, 'ordered')).toBe('partially_received');

    const fullLines: PurchaseOrderLine[] = [
      { ...partialLines[0], receivedQty: 10 },
    ];
    expect(derivePoStatus(fullLines, 'ordered')).toBe('received');
  });

  it('tracks departmental Stock Request partial & full issuance status', () => {
    const partial: StockRequestLine[] = [
      {
        itemId: 'i1',
        itemCode: 'OFF-001',
        itemName: 'A4 Paper',
        unitName: 'Ream',
        requestedQty: 10,
        issuedQty: 5,
      },
    ];
    expect(deriveRequestFulfillmentStatus(partial)).toBe('partially_issued');

    const complete: StockRequestLine[] = [{ ...partial[0], issuedQty: 10 }];
    expect(deriveRequestFulfillmentStatus(complete)).toBe('completed');
  });

  it('deduplicates low-stock & out-of-stock notifications when an unread alert already exists', () => {
    const unreadAlert: AppNotification = {
      id: 'ntf_1',
      title: 'Low Stock Alert',
      message: 'Already alerted',
      type: 'warning',
      targetId: 'itm_1',
      isRead: false,
      isSample: false,
      orgId: 'council',
      createdAt: null,
    };

    expect(shouldTriggerLowStockNotification(6, 4, 5, [], 'itm_1')).toBe('low_stock');
    expect(shouldTriggerLowStockNotification(4, 0, 5, [], 'itm_1')).toBe('out_of_stock');
    expect(shouldTriggerLowStockNotification(6, 4, 5, [unreadAlert], 'itm_1')).toBeNull();
  });

  it('keeps MAX_VOUCHER_LINES within Firestore 20-rule-read transaction ceiling', () => {
    expect(MAX_VOUCHER_LINES).toBeLessThanOrEqual(6);
    expect(MAX_VOUCHER_LINES).toBeGreaterThanOrEqual(1);
  });
});
