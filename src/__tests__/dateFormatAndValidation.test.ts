import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/firebase/client', () => ({
  auth: { currentUser: null },
  db: {},
  storage: {},
  FIREBASE_PROJECT_ID: 'test-project',
}));

import {
  formatCurrency,
  formatDate,
  formatDateTime,
  generateItemCode,
  isLowStockUnderFive,
  toIsoDateLocal,
} from '@/src/utils/dateFormat';
import { resolveDocumentUrl, validateUploadFile } from '@/src/firebase/storageService';

describe('Maldives Date, Timezone & Currency Formatting', () => {
  it('formats pure YYYY-MM-DD strings without UTC timezone day shift', () => {
    expect(formatDate('2026-04-15', 'DD MMM YYYY', 'Indian/Maldives')).toBe('15 Apr 2026');
    expect(formatDate('2026-04-15', 'DD/MM/YYYY', 'Indian/Maldives')).toBe('15/04/2026');
    expect(formatDate('2026-04-15', 'YYYY-MM-DD', 'Indian/Maldives')).toBe('2026-04-15');
  });

  it('converts UTC timestamps accurately into Indian/Maldives (UTC+5)', () => {
    // 2026-06-01T21:30:00Z is 2026-06-02 02:30 in Indian/Maldives (+05:00)
    const utcTimestamp = new Date('2026-06-01T21:30:00.000Z');
    expect(toIsoDateLocal(utcTimestamp, 'Indian/Maldives')).toBe('2026-06-02');
    expect(formatDateTime(utcTimestamp, 'DD MMM YYYY', 'Indian/Maldives')).toBe(
      '02 Jun 2026 · 02:30'
    );
  });

  it('formats Maldivian Rufiyaa (MVR) currency before or after amount', () => {
    expect(formatCurrency(1250.5, 'MVR', 'before')).toBe('MVR 1,250.50');
    expect(formatCurrency(1250.5, 'MVR', 'after')).toBe('1,250.50 MVR');
    expect(formatCurrency(99, '$', 'before')).toBe('$99.00');
  });

  it('generates sequential item codes per category and flags < 5 units low stock', () => {
    expect(generateItemCode('Office Supplies', ['OFF-001', 'OFF-002'])).toBe('OFF-003');
    expect(isLowStockUnderFive(4, false)).toBe(true);
    expect(isLowStockUnderFive(5, false)).toBe(false);
    expect(isLowStockUnderFive(2, true)).toBe(false);
  });
});

describe('Storage Upload Validation & Legacy Document Resolution', () => {
  it('accepts valid PDF and PNG documents within size bounds', () => {
    const pdf = new File(['%PDF-1.4 sample'], 'council-po.pdf', { type: 'application/pdf' });
    expect(validateUploadFile(pdf)).toEqual({ mimeType: 'application/pdf' });

    const png = new File(['png-bytes'], 'seal.png', { type: 'image/png' });
    expect(validateUploadFile(png, { imagesOnly: true })).toEqual({ mimeType: 'image/png' });
  });

  it('rejects disallowed executable files, empty files, and oversized files', () => {
    const exe = new File(['mz'], 'malware.exe', { type: 'application/x-msdownload' });
    expect(() => validateUploadFile(exe)).toThrow(/Unsupported file format/i);

    const empty = new File([], 'empty.pdf', { type: 'application/pdf' });
    expect(() => validateUploadFile(empty)).toThrow(/empty/i);

    const fakeLargePdf = new File(['x'], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(fakeLargePdf, 'size', { value: 12 * 1024 * 1024 });
    expect(() => validateUploadFile(fakeLargePdf)).toThrow(/maximum allowed size/i);
  });

  it('prefers Firebase Storage HTTPS URLs and preserves safe legacy Base64 DataURLs', () => {
    expect(
      resolveDocumentUrl({
        storageUrl: 'https://firebasestorage.googleapis.com/v0/b/bucket/o/po.pdf',
        legacyDataUrl: 'data:application/pdf;base64,JVBERi0x',
      })
    ).toBe('https://firebasestorage.googleapis.com/v0/b/bucket/o/po.pdf');

    expect(
      resolveDocumentUrl({
        legacyDataUrl: 'data:application/pdf;base64,JVBERi0x',
      })
    ).toBe('data:application/pdf;base64,JVBERi0x');

    // Blocks unsafe javascript: or text/html URIs
    expect(
      resolveDocumentUrl({
        storageUrl: 'javascript:alert(1)',
        legacyDataUrl: 'data:text/html;base64,PHNjcmlwdD4=',
      })
    ).toBeNull();
  });
});
