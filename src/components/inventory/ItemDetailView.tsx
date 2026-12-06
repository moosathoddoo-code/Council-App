import React, { useEffect, useMemo, useRef, useState } from 'react';
import JsBarcode from 'jsbarcode';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Edit3,
  Archive,
  RotateCcw,
  Printer,
  Package,
  MapPin,
  Tag,
  Calendar,
  FileText,
  Eye,
  Download,
  ExternalLink,
  X,
} from 'lucide-react';
import { useAuth } from '@/src/context/AuthContext';
import {
  formatCurrency,
  formatDate,
  getStockStatus,
  isLowStockUnderFive,
} from '@/src/utils/dateFormat';
import { resolveDocumentUrl } from '@/src/firebase/storageService';
import { StatusBadge } from '@/src/components/common/StatusBadge';
import { CouncilEmblem } from '@/src/components/common/CouncilEmblem';
import type { ItemWithCost, StockMovement } from '@/src/types/inventory';

interface ItemDetailViewProps {
  item: ItemWithCost | null;
  movements: StockMovement[];
  onBack: () => void;
  onEdit: (item: ItemWithCost) => void;
  onToggleArchive: (item: ItemWithCost) => void;
}

export function ItemDetailView({
  item,
  movements,
  onBack,
  onEdit,
  onToggleArchive,
}: ItemDetailViewProps) {
  const { appConfig, hasPermission } = useAuth();
  const canViewCosts = hasPermission('inventory', 'viewCosts');
  const canEdit = hasPermission('inventory', 'edit');
  const canArchive = hasPermission('inventory', 'archive');
  const barcodeRef = useRef<SVGSVGElement | null>(null);
  const [showPoPreview, setShowPoPreview] = useState(false);

  const itemMovements = useMemo(
    () => (item ? movements.filter((m) => m.itemId === item.id) : []),
    [item, movements]
  );

  useEffect(() => {
    if (!item || !barcodeRef.current) return;
    try {
      JsBarcode(barcodeRef.current, item.itemCode, {
        format: 'CODE128',
        lineColor: '#0F2A4A',
        width: 1.8,
        height: 48,
        displayValue: true,
        fontSize: 12,
        margin: 6,
      });
    } catch {
      // fallback if code contains unsupported characters
    }
  }, [item]);

  if (!item) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
        <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Item record not found.
        </p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#0F2A4A] px-4 py-2 text-xs font-semibold text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Return to Inventory
        </button>
      </div>
    );
  }

  const poUrl = resolveDocumentUrl({
    storageUrl: item.poFileUrl,
    legacyDataUrl: item.poFileDataUrl,
  });
  const isImagePo = Boolean(
    poUrl &&
      (poUrl.startsWith('data:image/') ||
        item.poMimeType?.startsWith('image/') ||
        /\.(png|jpe?g|webp)(\?|$)/i.test(poUrl))
  );

  const status = item.isArchived
    ? 'archived'
    : getStockStatus(item.currentQty, item.reorderLevel);

  const qrPayload = JSON.stringify({
    code: item.itemCode,
    name: item.name,
    location: item.locationName,
  });

  return (
    <div className="space-y-6">
      {/* Print-only Council Header */}
      <div className="hidden print-only border-b border-slate-300 pb-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <CouncilEmblem
              logoDataUrl={appConfig.logoDataUrl}
              councilName={appConfig.councilName}
              size="md"
            />
            <div>
              <p className="text-lg font-bold text-slate-900">{appConfig.councilName}</p>
              <p className="text-xs text-slate-600">Official Stock Item Label &amp; Ledger</p>
            </div>
          </div>
          <p className="font-mono text-xs text-slate-600">
            Printed: {formatDate(new Date(), appConfig.dateFormat, appConfig.timeZone)}
          </p>
        </div>
      </div>

      {/* Top Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Inventory
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Printer className="h-4 w-4" />
            Print Barcode / Label
          </button>
          {canEdit && (
            <button
              type="button"
              onClick={() => onEdit(item)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F2A4A] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163861]"
            >
              <Edit3 className="h-4 w-4" />
              Edit Item
            </button>
          )}
          {canArchive && (
            <button
              type="button"
              onClick={() => onToggleArchive(item)}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {item.isArchived ? (
                <>
                  <RotateCcw className="h-4 w-4 text-teal-600" />
                  Restore Item
                </>
              ) : (
                <>
                  <Archive className="h-4 w-4 text-amber-600" />
                  Archive Item
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Item Summary + Barcode/QR Card */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
          <div className="flex flex-col gap-5 sm:flex-row">
            <div className="flex h-28 w-28 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
              {item.photoUrl ? (
                <img
                  src={item.photoUrl}
                  alt={item.name}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <Package className="h-10 w-10 text-slate-400" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
                  {item.itemCode}
                </span>
                <StatusBadge status={status} />
              </div>

              <h2 className="mt-2 text-xl font-bold text-slate-900 dark:text-slate-100">
                {item.name}
              </h2>

              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5" />
                  {item.categoryName}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" />
                  {item.locationName}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5" />
                  Updated {formatDate(item.updatedAt, appConfig.dateFormat, appConfig.timeZone)}
                </span>
              </div>

              {item.description && (
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {item.description}
                </p>
              )}
            </div>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 dark:border-slate-800 sm:grid-cols-3 lg:grid-cols-5">
            <div
              className={
                isLowStockUnderFive(item.currentQty, item.isArchived)
                  ? `rounded-lg border p-2.5 ${
                      item.currentQty <= 0
                        ? 'border-red-200 bg-red-50/70 dark:border-red-900/60 dark:bg-red-950/30'
                        : 'border-amber-200 bg-amber-50/80 dark:border-amber-900/60 dark:bg-amber-950/30'
                    }`
                  : ''
              }
            >
              <p className="text-xs text-slate-500 dark:text-slate-400">Current Stock</p>
              <p
                className={`mt-1 font-mono text-lg font-bold tabular-nums ${
                  !item.isArchived && item.currentQty <= 0
                    ? 'text-red-700 dark:text-red-400'
                    : isLowStockUnderFive(item.currentQty, item.isArchived)
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {item.currentQty} {item.unitName}
              </p>
              {isLowStockUnderFive(item.currentQty, item.isArchived) && (
                <p className="mt-0.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  Low stock alert (&lt; 5)
                </p>
              )}
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Reorder Level</p>
              <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                {item.reorderLevel} {item.unitName}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Expiry Tracking</p>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-800 dark:text-slate-200">
                {item.trackExpiry && item.expiryDate
                  ? formatDate(item.expiryDate, appConfig.dateFormat, appConfig.timeZone)
                  : 'Not Tracked'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Primary Supplier</p>
              <p className="mt-1 truncate text-sm font-medium text-slate-800 dark:text-slate-200">
                {item.supplierName || '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">PO Number &amp; Document</p>
              <p className="mt-1 truncate font-mono text-sm font-medium text-slate-800 dark:text-slate-200">
                {item.poNumber || '—'}
              </p>
              {poUrl ? (
                <button
                  type="button"
                  onClick={() => setShowPoPreview(true)}
                  className="no-print mt-1 inline-flex items-center gap-1 rounded bg-teal-50 px-2 py-0.5 text-[11px] font-semibold text-teal-800 hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-300 dark:hover:bg-teal-900/60"
                >
                  <Eye className="h-3 w-3" />
                  View PO
                </button>
              ) : (
                <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                  No PO file
                </p>
              )}
            </div>
          </div>

          {canViewCosts && (
            <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 dark:border-slate-800">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Unit Cost</p>
                <p className="tabular-nums mt-1 font-mono text-base font-bold text-[#0F2A4A] dark:text-[#0F9D8A]">
                  {formatCurrency(
                    item.unitCost ?? 0,
                    appConfig.currencySymbol,
                    appConfig.currencyPosition
                  )}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Total Stock Value</p>
                <p className="tabular-nums mt-1 font-mono text-base font-bold text-[#0F2A4A] dark:text-[#0F9D8A]">
                  {formatCurrency(
                    (item.unitCost ?? 0) * item.currentQty,
                    appConfig.currencySymbol,
                    appConfig.currencyPosition
                  )}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Barcode & QR Code Label Card */}
        <div className="erp-card flex flex-col items-center justify-between p-6 text-center">
          <div className="w-full">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Shelf Barcode &amp; QR Label
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {appConfig.councilName}
            </p>
          </div>

          <div className="my-4 rounded-lg border border-slate-200 bg-white p-3">
            <QRCodeSVG value={qrPayload} size={112} fgColor="#0F2A4A" />
          </div>

          <div className="flex w-full justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-2">
            <svg ref={barcodeRef} className="max-w-full" />
          </div>

          <p className="mt-3 text-xs font-medium text-slate-600 dark:text-slate-400">
            {item.locationName}
          </p>
        </div>
      </div>

      {/* Full Movement History */}
      <section className="erp-card overflow-hidden">
        <div className="border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Item Movement History ({itemMovements.length})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Immutable chronological record of every stock change for {item.itemCode}.
          </p>
        </div>

        {itemMovements.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-slate-500">
            No stock movements recorded for this item yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-800/80 dark:text-slate-400">
                <tr>
                  <th className="px-6 py-3 font-semibold">Date</th>
                  <th className="px-4 py-3 font-semibold">Type</th>
                  <th className="px-4 py-3 font-semibold">Reference</th>
                  <th className="px-4 py-3 text-right font-semibold">Change</th>
                  <th className="px-4 py-3 text-right font-semibold">Balance</th>
                  <th className="px-4 py-3 font-semibold">Given / Recorded By</th>
                  <th className="px-4 py-3 font-semibold">Taken By</th>
                  <th className="px-6 py-3 font-semibold">Reason / Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {itemMovements.map((mov) => {
                  const pos = mov.quantityChange > 0;
                  const neutral = mov.quantityChange === 0;
                  return (
                    <tr key={mov.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="tabular-nums whitespace-nowrap px-6 py-3.5 font-mono text-slate-600 dark:text-slate-300">
                        {formatDate(
                          mov.effectiveDate || mov.createdAt,
                          appConfig.dateFormat,
                          appConfig.timeZone
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-medium capitalize text-slate-800 dark:text-slate-200">
                        {mov.movementType.replace('_', ' ')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 font-mono text-slate-500 dark:text-slate-400">
                        {mov.referenceNo || '—'}
                      </td>
                      <td
                        className={`tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-mono font-semibold ${
                          neutral
                            ? 'text-slate-600 dark:text-slate-300'
                            : pos
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {pos ? '+' : ''}
                        {mov.quantityChange} {mov.unitName}
                      </td>
                      <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-mono text-slate-700 dark:text-slate-300">
                        {mov.previousQty} → {mov.newQty}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-700 dark:text-slate-300">
                        {mov.performedByName}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-slate-700 dark:text-slate-300">
                        {mov.recipientName || '—'}
                      </td>
                      <td className="px-6 py-3.5 text-slate-600 dark:text-slate-400">
                        {mov.reason}
                        {mov.fromLocationName && mov.toLocationName
                          ? ` (${mov.fromLocationName} → ${mov.toLocationName})`
                          : mov.departmentName
                            ? ` (${mov.departmentName})`
                            : ''}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showPoPreview && poUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileText className="h-5 w-5 shrink-0 text-teal-600" />
                <div className="min-w-0">
                  <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                    Purchase Order — {item.poNumber || item.itemCode}
                  </h3>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {item.poFileName || 'Attached Purchase Order'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={poUrl}
                  target="_blank"
                  rel="noreferrer"
                  download={item.poFileName || `${item.itemCode}-PO`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A4A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163861]"
                >
                  {poUrl.startsWith('https://') ? (
                    <ExternalLink className="h-3.5 w-3.5" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  Open / Download
                </a>
                <button
                  type="button"
                  onClick={() => setShowPoPreview(false)}
                  aria-label="Close preview"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto rounded-lg border border-slate-200 bg-slate-50 p-2 dark:border-slate-800 dark:bg-slate-950">
              {isImagePo ? (
                <img
                  src={poUrl}
                  alt={item.poFileName || 'Purchase Order'}
                  className="mx-auto max-h-[70vh] w-auto object-contain"
                />
              ) : (
                <iframe
                  title={item.poFileName || 'Purchase Order PDF'}
                  src={poUrl}
                  className="h-[68vh] w-full rounded border-0 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
