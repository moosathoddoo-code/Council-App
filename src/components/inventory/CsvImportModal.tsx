import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, Upload, CheckCircle2, AlertCircle } from 'lucide-react';
import { doc, serverTimestamp, type WriteBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase/client';
import { commitOpsInChunks, recordAuditLog } from '@/src/firebase/seedService';
import { makeEntityId } from '@/src/firebase/stockService';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import { downloadCsvTemplate } from '@/src/utils/dateFormat';
import { SideDrawer } from '@/src/components/common/SideDrawer';
import type { ItemWithCost, MasterLookup } from '@/src/types/inventory';

interface CsvImportModalProps {
  isOpen: boolean;
  existingItems: ItemWithCost[];
  categories: MasterLookup[];
  units: MasterLookup[];
  locations: MasterLookup[];
  onClose: () => void;
}

interface ParsedRow {
  rowNum: number;
  itemCode: string;
  name: string;
  categoryName: string;
  unitName: string;
  currentQty: number;
  reorderLevel: number;
  locationName: string;
  supplierName: string;
  poNumber: string;
  description: string;
  unitCost: number;
  expiryDate: string;
  error?: string;
}

export function CsvImportModal({
  isOpen,
  existingItems,
  categories,
  units,
  locations,
  onClose,
}: CsvImportModalProps) {
  const { userProfile, hasPermission } = useAuth();
  const { showToast } = useToast();
  const canViewCosts = hasPermission('inventory', 'viewCosts');

  const [rows, setRows] = useState<ParsedRow[]>([]);
  const [importing, setImporting] = useState(false);

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

    const existingCodeSet = new Set(existingItems.map((i) => i.itemCode.toUpperCase()));
    const seenInFile = new Set<string>();

    const parsed: ParsedRow[] = rawRows.map((r, idx) => {
      const code = String(r.itemCode || r['Item Code'] || '').trim().toUpperCase();
      const name = String(r.name || r['Item Name'] || '').trim();
      const categoryName = String(
        r.categoryName || r['Category'] || categories[0]?.name || 'Office Supplies'
      ).trim();
      const unitName = String(r.unitName || r['Unit'] || units[0]?.name || 'Piece').trim();
      const currentQty = Number(r.currentQty ?? r['Current Quantity'] ?? 0);
      const reorderLevel = Number(r.reorderLevel ?? r['Reorder Level'] ?? 5);
      const locationName = String(
        r.locationName || r['Location'] || locations[0]?.name || 'Main Store Room A'
      ).trim();
      const supplierName = String(r.supplierName || r['Supplier'] || '').trim();
      const poNumber = String(r.poNumber || r['PO Number'] || '').trim().slice(0, 64);
      const description = String(r.description || r['Description'] || '').trim();
      const unitCost = Number(r.unitCost ?? r['Unit Cost'] ?? 0);
      const expiryDate = String(r.expiryDate || r['Expiry Date'] || '').trim();

      let error: string | undefined;
      if (!code || code.length < 2) error = 'Missing itemCode';
      else if (!name || name.length < 2) error = 'Missing item name';
      else if (existingCodeSet.has(code)) error = `Duplicate code (${code} exists)`;
      else if (seenInFile.has(code)) error = `Duplicate code in CSV (${code})`;
      else if (Number.isNaN(currentQty) || currentQty < 0) error = 'Invalid negative quantity';
      else if (Number.isNaN(reorderLevel) || reorderLevel < 0) error = 'Invalid reorder level';
      else if (Number.isNaN(unitCost) || unitCost < 0) error = 'Invalid unit cost';

      if (code) seenInFile.add(code);

      return {
        rowNum: idx + 2,
        itemCode: code,
        name,
        categoryName,
        unitName,
        currentQty,
        reorderLevel,
        locationName,
        supplierName,
        poNumber,
        description,
        unitCost,
        expiryDate,
        error,
      };
    });

    setRows(parsed);
  };

  const validRows = rows.filter((r) => !r.error);

  const handleImport = async () => {
    if (!userProfile || validRows.length === 0) return;
    setImporting(true);

    try {
      const now = serverTimestamp();
      const ops: ((batch: WriteBatch) => void)[] = [];

      validRows.slice(0, 150).forEach((row) => {
        const cat =
          categories.find((c) => c.name.toLowerCase() === row.categoryName.toLowerCase()) ??
          categories[0];
        const unit =
          units.find((u) => u.name.toLowerCase() === row.unitName.toLowerCase()) ?? units[0];
        const loc =
          locations.find((l) => l.name.toLowerCase() === row.locationName.toLowerCase()) ??
          locations[0];

        const itemId = makeEntityId('imp');
        const movId = row.currentQty > 0 ? makeEntityId('mov') : undefined;

        ops.push((batch) => {
          batch.set(doc(db, 'items', itemId), {
            id: itemId,
            itemCode: row.itemCode,
            name: row.name,
            categoryId: cat?.id || 'cat_office',
            categoryName: cat?.name || row.categoryName,
            ...(row.description ? { description: row.description.slice(0, 600) } : {}),
            unitId: unit?.id || 'unit_piece',
            unitName: unit?.name || row.unitName,
            currentQty: row.currentQty,
            reorderLevel: row.reorderLevel,
            locationId: loc?.id || 'loc_store_a',
            locationName: loc?.name || row.locationName,
            ...(row.supplierName ? { supplierName: row.supplierName.slice(0, 120) } : {}),
            ...(row.poNumber ? { poNumber: row.poNumber } : {}),
            ...(movId ? { lastMovementId: movId } : {}),
            trackExpiry: Boolean(row.expiryDate),
            ...(row.expiryDate ? { expiryDate: row.expiryDate } : {}),
            isArchived: false,
            isSample: false,
            orgId: 'council',
            createdByUid: userProfile.uid,
            updatedByUid: userProfile.uid,
            createdAt: now,
            updatedAt: now,
          });

          batch.set(doc(db, 'itemCosts', itemId), {
            itemId,
            unitCost: canViewCosts ? row.unitCost : 0,
            isSample: false,
            orgId: 'council',
            updatedByUid: userProfile.uid,
            updatedAt: now,
          });

          if (movId && row.currentQty > 0) {
            batch.set(doc(db, 'stockMovements', movId), {
              id: movId,
              itemId,
              itemCode: row.itemCode,
              itemName: row.name,
              movementType: 'initial',
              quantityChange: row.currentQty,
              previousQty: 0,
              newQty: row.currentQty,
              unitName: unit?.name || row.unitName,
              ...(row.poNumber ? { poNumber: row.poNumber, referenceNo: row.poNumber } : {}),
              reason: 'CSV bulk inventory import',
              performedByUid: userProfile.uid,
              performedByName: userProfile.fullName,
              effectiveDate: new Date().toISOString().slice(0, 10),
              isSample: false,
              orgId: 'council',
              createdAt: now,
            });
          }
        });
      });

      // Commit 4 items per batch so paired rule reads stay well below Firestore's 20-read cap
      await commitOpsInChunks(ops, 4, 'items/csvImport');

      await recordAuditLog({
        action: 'CSV_IMPORT',
        module: 'inventory',
        details: `Imported ${Math.min(validRows.length, 150)} inventory items via CSV.`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        'CSV Import Complete',
        'success',
        `${Math.min(validRows.length, 150)} items added to inventory.`
      );
      setRows([]);
      onClose();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'items/csvImport');
    } finally {
      setImporting(false);
    }
  };

  return (
    <SideDrawer
      isOpen={isOpen}
      onClose={onClose}
      title="Import Inventory from CSV / Excel"
      subtitle="Download the template, fill your stock items, and verify the preview before saving."
      size="xl"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={validRows.length === 0 || importing}
            onClick={handleImport}
            className="rounded-lg bg-[#0F2A4A] px-5 py-2 text-sm font-semibold text-white hover:bg-[#163861] disabled:opacity-50"
          >
            {importing ? 'Importing...' : `Import ${validRows.length} Valid Items`}
          </button>
        </>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950">
          <div className="text-xs text-slate-600 dark:text-slate-400">
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              Step 1: Prepare your spreadsheet
            </p>
            <p className="mt-0.5">
              Required columns: itemCode, name, categoryName, unitName, currentQty, reorderLevel, locationName
            </p>
          </div>
          <button
            type="button"
            onClick={() => downloadCsvTemplate(canViewCosts)}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-4 w-4" strokeWidth={1.75} />
            Download Template
          </button>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
            Step 2: Upload Filled Spreadsheet
          </label>
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 px-6 py-8 text-center transition-colors hover:border-[#0F9D8A] dark:border-slate-700">
            <Upload className="h-7 w-7 text-[#0F9D8A]" strokeWidth={1.75} />
            <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Click to select CSV or Excel (.xlsx) file
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Duplicate codes and negative quantities are automatically flagged before import.
            </p>
            <input
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
        </div>

        {rows.length > 0 && (
          <div>
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Validation Preview (<span className="tabular-nums">{validRows.length}</span> valid ·{' '}
                <span className="tabular-nums">{rows.length - validRows.length}</span> skipped)
              </span>
            </div>
            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/90 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Row</th>
                    <th className="px-3 py-2.5">Code</th>
                    <th className="px-3 py-2.5">Name</th>
                    <th className="px-3 py-2.5 text-right">Qty</th>
                    <th className="px-3 py-2.5">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((r) => (
                    <tr key={r.rowNum} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="px-3 py-2 font-mono tabular-nums">{r.rowNum}</td>
                      <td className="px-3 py-2 font-mono font-medium">{r.itemCode || '—'}</td>
                      <td className="px-3 py-2">{r.name || '—'}</td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{r.currentQty}</td>
                      <td className="px-3 py-2">
                        {r.error ? (
                          <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400">
                            <AlertCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                            {r.error}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                            Ready
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </SideDrawer>
  );
}
