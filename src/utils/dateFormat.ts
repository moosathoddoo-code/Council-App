import * as XLSX from 'xlsx';
import type { ItemWithCost } from '@/src/types/inventory';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Converts Firestore Timestamp, Date, ISO string, or epoch ms into a JS Date.
 */
export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    const d = (value as { toDate: () => Date }).toDate();
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'object' && value !== null && 'seconds' in value) {
    const secs = Number((value as { seconds: number }).seconds);
    const d = new Date(secs * 1000);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

/**
 * Strictly formats every date as DD MMM YYYY (e.g., 04 Dec 2026).
 */
export function formatDate(value: unknown): string {
  const date = toDate(value);
  if (!date) return '—';
  const day = String(date.getDate()).padStart(2, '0');
  const month = MONTHS[date.getMonth()];
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Formats date + time while preserving DD MMM YYYY date format.
 */
export function formatDateTime(value: unknown): string {
  const date = toDate(value);
  if (!date) return '—';
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${formatDate(date)} · ${hours}:${mins}`;
}

/**
 * Calculates whole days from today until target date.
 */
export function daysUntil(value: unknown): number | null {
  const target = toDate(value);
  if (!target) return null;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  return Math.round((startOfTarget - startOfToday) / (1000 * 60 * 60 * 24));
}

export function formatCurrency(
  amount: number,
  symbol = '$',
  position: 'before' | 'after' = 'before'
): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const cleanSym = (symbol || '$').trim();
  if (position === 'after') {
    return `${formatted} ${cleanSym}`;
  }
  return cleanSym.length > 1 ? `${cleanSym} ${formatted}` : `${cleanSym}${formatted}`;
}

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';

export const LOW_STOCK_HIGHLIGHT_THRESHOLD = 5;

export function isLowStockUnderFive(currentQty: number, isArchived = false): boolean {
  return !isArchived && currentQty < LOW_STOCK_HIGHLIGHT_THRESHOLD;
}

export function getStockStatus(currentQty: number, reorderLevel: number): StockStatus {
  if (currentQty <= 0) return 'out_of_stock';
  if (currentQty <= reorderLevel) return 'low_stock';
  return 'in_stock';
}

export function getStockStatusLabel(status: StockStatus): string {
  switch (status) {
    case 'out_of_stock':
      return 'Out of Stock';
    case 'low_stock':
      return 'Low Stock';
    case 'in_stock':
      return 'In Stock';
  }
}

/**
 * Generates an automatic item code based on category prefix and sequence.
 */
export function generateItemCode(categoryName: string, existingCodes: string[]): string {
  const clean = categoryName.replace(/[^a-zA-Z]/g, '').toUpperCase();
  const prefix = (clean.slice(0, 3) || 'ITM').padEnd(3, 'X');
  let num = 1;
  const codeSet = new Set(existingCodes.map((c) => c.toUpperCase()));
  while (codeSet.has(`${prefix}-${String(num).padStart(3, '0')}`)) {
    num += 1;
  }
  return `${prefix}-${String(num).padStart(3, '0')}`;
}

/**
 * Export inventory rows to CSV or Excel (.xlsx), respecting cost permissions.
 */
export function exportInventoryData(
  items: ItemWithCost[],
  format: 'csv' | 'xlsx',
  includeCosts: boolean,
  currencySymbol: string,
  councilName: string
): void {
  const rows = items.map((item) => {
    const status = getStockStatusLabel(getStockStatus(item.currentQty, item.reorderLevel));
    const base: Record<string, string | number> = {
      'Item Code': item.itemCode,
      'Item Name': item.name,
      Category: item.categoryName,
      'Unit of Measure': item.unitName,
      'Current Quantity': item.currentQty,
      'Reorder Level': item.reorderLevel,
      'Storage Location': item.locationName,
      Supplier: item.supplierName || '',
      'PO Number': item.poNumber || '',
      Status: status,
      'Expiry Date': item.trackExpiry && item.expiryDate ? formatDate(item.expiryDate) : 'N/A',
      'Last Updated': formatDate(item.updatedAt),
    };
    if (includeCosts) {
      const unitCost = item.unitCost ?? 0;
      base[`Unit Cost (${currencySymbol})`] = Number(unitCost.toFixed(2));
      base[`Total Value (${currencySymbol})`] = Number((unitCost * item.currentQty).toFixed(2));
    }
    return base;
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Inventory');
  const safeName = councilName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const dateStamp = formatDate(new Date()).replace(/\s+/g, '-');

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeName}-inventory-${dateStamp}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  } else {
    XLSX.writeFile(workbook, `${safeName}-inventory-${dateStamp}.xlsx`);
  }
}

export function downloadCsvTemplate(includeCosts: boolean): void {
  const headers = [
    'itemCode',
    'name',
    'categoryName',
    'unitName',
    'currentQty',
    'reorderLevel',
    'locationName',
    'supplierName',
    'poNumber',
    'description',
    ...(includeCosts ? ['unitCost'] : []),
    'expiryDate',
  ];
  const sampleRow = [
    'OFF-101',
    'A4 Copy Paper 80gsm (500 Sheets)',
    'Office Supplies',
    'Ream',
    '45',
    '15',
    'Main Store Room A',
    'Civic Stationery Co.',
    'PO-2026-014',
    'Standard white multi-purpose printer paper',
    ...(includeCosts ? ['5.50'] : []),
    '',
  ];
  const csv = `${headers.join(',')}\n${sampleRow.map((v) => `"${v}"`).join(',')}\n`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'civicstore-inventory-import-template.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export function toIsoDateLocal(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function isDateWithinRange(
  value: unknown,
  fromDate?: string,
  toDateStr?: string
): boolean {
  const d = toDate(value);
  if (!d) return false;
  const iso = toIsoDateLocal(d);
  if (fromDate && iso < fromDate) return false;
  if (toDateStr && iso > toDateStr) return false;
  return true;
}

export function exportRowsToFile(
  rows: Record<string, string | number>[],
  sheetName: string,
  filenamePrefix: string,
  format: 'csv' | 'xlsx',
  councilName: string
): void {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));
  const safeCouncil = councilName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const dateStamp = formatDate(new Date()).replace(/\s+/g, '-');
  const filename = `${safeCouncil}-${filenamePrefix}-${dateStamp}`;

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filename}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  } else {
    XLSX.writeFile(workbook, `${filename}.xlsx`);
  }
}

