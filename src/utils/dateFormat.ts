import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { DateFormatOption, ItemWithCost } from '@/src/types/inventory';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DEFAULT_TIME_ZONE = 'Indian/Maldives';

/**
 * Converts Firestore Timestamp, Date, ISO string, or epoch ms into a JS Date.
 */
export function toDate(value: unknown): Date | null {
  if (!value) return null;
  if (value instanceof Date) return isNaN(value.getTime()) ? null : value;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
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

interface ZonedParts {
  year: string;
  monthIndex: number; // 0-11
  monthNum: string;
  day: string;
  hour: string;
  minute: string;
}

function getZonedParts(date: Date, timeZone = DEFAULT_TIME_ZONE): ZonedParts {
  const tz = timeZone || DEFAULT_TIME_ZONE;
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const monthNum = map.month || String(date.getUTCMonth() + 1).padStart(2, '0');
    const hour = map.hour === '24' ? '00' : map.hour || '00';
    return {
      year: map.year || String(date.getUTCFullYear()),
      monthIndex: Math.max(0, Math.min(11, Number(monthNum) - 1)),
      monthNum,
      day: map.day || String(date.getUTCDate()).padStart(2, '0'),
      hour,
      minute: map.minute || '00',
    };
  } catch {
    return {
      year: String(date.getFullYear()),
      monthIndex: date.getMonth(),
      monthNum: String(date.getMonth() + 1).padStart(2, '0'),
      day: String(date.getDate()).padStart(2, '0'),
      hour: String(date.getHours()).padStart(2, '0'),
      minute: String(date.getMinutes()).padStart(2, '0'),
    };
  }
}

/**
 * Formats date in the configured format & Maldives timezone (defaults to DD MMM YYYY, Indian/Maldives).
 * Pure YYYY-MM-DD strings render calendar dates directly without timezone day shifts.
 */
export function formatDate(
  value: unknown,
  dateFormat: DateFormatOption = 'DD MMM YYYY',
  timeZone = DEFAULT_TIME_ZONE
): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [y, m, d] = value.trim().split('-');
    const mIdx = Math.max(0, Math.min(11, Number(m) - 1));
    if (dateFormat === 'DD/MM/YYYY') return `${d}/${m}/${y}`;
    if (dateFormat === 'YYYY-MM-DD') return `${y}-${m}-${d}`;
    return `${d} ${MONTHS[mIdx]} ${y}`;
  }

  const date = toDate(value);
  if (!date) return '—';
  const parts = getZonedParts(date, timeZone);

  if (dateFormat === 'DD/MM/YYYY') {
    return `${parts.day}/${parts.monthNum}/${parts.year}`;
  }
  if (dateFormat === 'YYYY-MM-DD') {
    return `${parts.year}-${parts.monthNum}-${parts.day}`;
  }
  return `${parts.day} ${MONTHS[parts.monthIndex]} ${parts.year}`;
}

/**
 * Formats date + time in the configured council timezone (defaults to Indian/Maldives UTC+5).
 */
export function formatDateTime(
  value: unknown,
  dateFormat: DateFormatOption = 'DD MMM YYYY',
  timeZone = DEFAULT_TIME_ZONE
): string {
  const date = toDate(value);
  if (!date) return '—';
  const parts = getZonedParts(date, timeZone);
  return `${formatDate(date, dateFormat, timeZone)} · ${parts.hour}:${parts.minute}`;
}

/**
 * Calculates whole days from today until target date.
 */
export function daysUntil(value: unknown, timeZone = DEFAULT_TIME_ZONE): number | null {
  let targetIso: string | null = null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    targetIso = value.trim();
  } else {
    const target = toDate(value);
    if (!target) return null;
    targetIso = toIsoDateLocal(target, timeZone);
  }
  const todayIso = toIsoDateLocal(new Date(), timeZone);
  const startOfToday = Date.parse(`${todayIso}T00:00:00Z`);
  const startOfTarget = Date.parse(`${targetIso}T00:00:00Z`);
  return Math.round((startOfTarget - startOfToday) / (1000 * 60 * 60 * 24));
}

export function formatCurrency(
  amount: number,
  symbol = 'MVR',
  position: 'before' | 'after' = 'before'
): string {
  const num = Number.isFinite(amount) ? amount : 0;
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const cleanSym = (symbol || 'MVR').trim();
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
  councilName: string,
  dateFormat: DateFormatOption = 'DD MMM YYYY',
  timeZone = DEFAULT_TIME_ZONE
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
      'Expiry Date':
        item.trackExpiry && item.expiryDate
          ? formatDate(item.expiryDate, dateFormat, timeZone)
          : 'N/A',
      'Last Updated': formatDate(item.updatedAt, dateFormat, timeZone),
    };
    if (includeCosts) {
      const unitCost = item.unitCost ?? 0;
      base[`Unit Cost (${currencySymbol})`] = Number(unitCost.toFixed(2));
      base[`Total Value (${currencySymbol})`] = Number((unitCost * item.currentQty).toFixed(2));
    }
    return base;
  });

  exportRowsToFile(rows, 'Inventory', 'inventory', format, councilName);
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
    'Island Stationers Maldives',
    'PO-2026-014',
    'Standard white multi-purpose printer paper',
    ...(includeCosts ? ['85.00'] : []),
    '',
  ];
  const csv = `${headers.join(',')}\n${sampleRow.map((v) => `"${v}"`).join(',')}\n`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'council-inventory-import-template.csv';
  link.click();
  URL.revokeObjectURL(url);
}

export function toIsoDateLocal(d: Date = new Date(), timeZone = DEFAULT_TIME_ZONE): string {
  const parts = getZonedParts(d, timeZone);
  return `${parts.year}-${parts.monthNum}-${parts.day}`;
}

export function isDateWithinRange(
  value: unknown,
  fromDate?: string,
  toDateStr?: string,
  timeZone = DEFAULT_TIME_ZONE
): boolean {
  let iso: string | null = null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    iso = value.trim();
  } else {
    const d = toDate(value);
    if (!d) return false;
    iso = toIsoDateLocal(d, timeZone);
  }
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
  const dateStamp = toIsoDateLocal(new Date());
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

export interface PdfReportOptions {
  title: string;
  subtitle?: string;
  councilName: string;
  address?: string;
  contactLine?: string;
  preparedBy: string;
  filtersSummary?: string;
  columns: string[];
  rows: (string | number)[][];
  summaryLines?: string[];
  fileNamePrefix: string;
  dateFormat?: DateFormatOption;
  timeZone?: string;
}

/**
 * Generates an official council PDF report with letterhead, filters metadata, styled table, and page numbers.
 */
export function exportReportToPdf(opts: PdfReportOptions): void {
  const landscape = opts.columns.length > 6;
  const pdf = new jsPDF({
    orientation: landscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const tz = opts.timeZone || DEFAULT_TIME_ZONE;
  const df = opts.dateFormat || 'DD MMM YYYY';

  // Top Header Band
  pdf.setFillColor(15, 42, 74); // #0F2A4A Navy
  pdf.rect(0, 0, pageWidth, 24, 'F');
  pdf.setFillColor(15, 157, 138); // #0F9D8A Teal accent rule
  pdf.rect(0, 24, pageWidth, 1.5, 'F');

  pdf.setTextColor(255, 255, 255);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text(opts.councilName || 'Local Council Office', 14, 10);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  const subHeader = [opts.address, opts.contactLine].filter(Boolean).join(' · ');
  if (subHeader) {
    pdf.text(subHeader.slice(0, 110), 14, 15.5);
  }
  pdf.text(opts.title, 14, subHeader ? 20.5 : 17);

  pdf.setFontSize(8.5);
  pdf.text(`Prepared by: ${opts.preparedBy}`, pageWidth - 14, 10, { align: 'right' });
  pdf.text(`Generated: ${formatDateTime(new Date(), df, tz)}`, pageWidth - 14, 15.5, {
    align: 'right',
  });

  let cursorY = 31;
  pdf.setTextColor(30, 41, 59);
  if (opts.subtitle) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.text(opts.subtitle, 14, cursorY);
    cursorY += 5;
  }
  if (opts.filtersSummary) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(`Filters: ${opts.filtersSummary}`, 14, cursorY);
    cursorY += 5;
  }
  if (opts.summaryLines && opts.summaryLines.length > 0) {
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(15, 42, 74);
    pdf.text(opts.summaryLines.join('   |   '), 14, cursorY);
    cursorY += 5;
  }

  autoTable(pdf, {
    startY: cursorY + 1,
    head: [opts.columns],
    body: opts.rows,
    styles: {
      fontSize: 8,
      cellPadding: 2.2,
      textColor: [30, 41, 59],
    },
    headStyles: {
      fillColor: [15, 42, 74],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    margin: { left: 14, right: 14, bottom: 16 },
    didDrawPage: (data) => {
      const pageCount = pdf.getNumberOfPages();
      const pageHeight = pdf.internal.pageSize.getHeight();
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(
        `${opts.councilName} — Confidential Official Record`,
        14,
        pageHeight - 8
      );
      pdf.text(
        `Page ${data.pageNumber} of ${pageCount}`,
        pageWidth - 14,
        pageHeight - 8,
        { align: 'right' }
      );
    },
  });

  const safeCouncil = (opts.councilName || 'council')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
  pdf.save(`${safeCouncil}-${opts.fileNamePrefix}-${toIsoDateLocal(new Date(), tz)}.pdf`);
}
