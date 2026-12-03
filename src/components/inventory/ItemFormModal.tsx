import React, { useEffect, useState } from 'react';
import { X, RefreshCw, Upload, Trash2, AlertCircle, FileText, CheckCircle2 } from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/src/firebase/client';
import { recordAuditLog } from '@/src/firebase/seedService';
import { useAuth } from '@/src/context/AuthContext';
import { useToast } from '@/src/context/ToastContext';
import { generateItemCode } from '@/src/utils/dateFormat';
import { compressImageToDataUrl } from '@/src/utils/imageCompress';
import { readDocumentToDataUrl } from '@/src/utils/fileAttachment';
import { SideDrawer } from '@/src/components/common/SideDrawer';
import type { ItemWithCost, MasterLookup } from '@/src/types/inventory';

interface ItemFormModalProps {
  isOpen: boolean;
  editingItem: ItemWithCost | null;
  existingItems: ItemWithCost[];
  categories: MasterLookup[];
  units: MasterLookup[];
  locations: MasterLookup[];
  onClose: () => void;
}

export function ItemFormModal({
  isOpen,
  editingItem,
  existingItems,
  categories,
  units,
  locations,
  onClose,
}: ItemFormModalProps) {
  const { userProfile, appConfig, hasPermission } = useAuth();
  const { showToast } = useToast();
  const canViewCosts = hasPermission('inventory', 'viewCosts');

  const [name, setName] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [unitId, setUnitId] = useState('');
  const [currentQty, setCurrentQty] = useState('0');
  const [reorderLevel, setReorderLevel] = useState('5');
  const [locationId, setLocationId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [poNumber, setPoNumber] = useState('');
  const [poFileName, setPoFileName] = useState('');
  const [poFileDataUrl, setPoFileDataUrl] = useState('');
  const [poReading, setPoReading] = useState(false);
  const [unitCost, setUnitCost] = useState('0');
  const [trackExpiry, setTrackExpiry] = useState(false);
  const [expiryDate, setExpiryDate] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [qtyChangeReason, setQtyChangeReason] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const activeCategories = categories.filter((c) => c.isActive);
  const activeUnits = units.filter((u) => u.isActive);
  const activeLocations = locations.filter((l) => l.isActive);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    if (editingItem) {
      setName(editingItem.name);
      setItemCode(editingItem.itemCode);
      setCategoryId(editingItem.categoryId);
      setDescription(editingItem.description || '');
      setUnitId(editingItem.unitId);
      setCurrentQty(String(editingItem.currentQty));
      setReorderLevel(String(editingItem.reorderLevel));
      setLocationId(editingItem.locationId);
      setSupplierName(editingItem.supplierName || '');
      setPoNumber(editingItem.poNumber || '');
      setPoFileName(editingItem.poFileName || '');
      setPoFileDataUrl(editingItem.poFileDataUrl || '');
      setUnitCost(String(editingItem.unitCost ?? 0));
      setTrackExpiry(editingItem.trackExpiry);
      setExpiryDate(editingItem.expiryDate || '');
      setPhotoUrl(editingItem.photoUrl || '');
      setQtyChangeReason('');
    } else {
      const defaultCat = activeCategories[0];
      const existingCodes = existingItems.map((i) => i.itemCode);
      setName('');
      setCategoryId(defaultCat?.id || '');
      setItemCode(generateItemCode(defaultCat?.name || 'Item', existingCodes));
      setDescription('');
      setUnitId(activeUnits[0]?.id || '');
      setCurrentQty('0');
      setReorderLevel('5');
      setLocationId(activeLocations[0]?.id || '');
      setSupplierName('');
      setPoNumber('');
      setPoFileName('');
      setPoFileDataUrl('');
      setUnitCost('0');
      setTrackExpiry(false);
      setExpiryDate('');
      setPhotoUrl('');
      setQtyChangeReason('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, editingItem]);

  useEffect(() => {
    if (!isOpen || editingItem) return;
    if (!categoryId && activeCategories[0]) setCategoryId(activeCategories[0].id);
    if (!unitId && activeUnits[0]) setUnitId(activeUnits[0].id);
    if (!locationId && activeLocations[0]) setLocationId(activeLocations[0].id);
  }, [
    isOpen,
    editingItem,
    categoryId,
    unitId,
    locationId,
    activeCategories,
    activeUnits,
    activeLocations,
  ]);

  const handleRegenerateCode = () => {
    const cat = activeCategories.find((c) => c.id === categoryId);
    const existingCodes = existingItems
      .filter((i) => i.id !== editingItem?.id)
      .map((i) => i.itemCode);
    setItemCode(generateItemCode(cat?.name || 'Item', existingCodes));
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file, 480, 0.78);
      setPhotoUrl(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process image.');
    }
  };

  const handlePoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setPoReading(true);
    try {
      const { fileName, dataUrl } = await readDocumentToDataUrl(file, 'Purchase Order');
      setPoFileName(fileName);
      setPoFileDataUrl(dataUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process Purchase Order file.');
    } finally {
      setPoReading(false);
    }
  };

  const qtyChanged = editingItem ? Number(currentQty) !== editingItem.currentQty : false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!userProfile) return;

    const cleanName = name.trim();
    const cleanCode = itemCode.trim().toUpperCase();
    const qtyNum = Number(currentQty);
    const reorderNum = Number(reorderLevel);
    const costNum = Number(unitCost || '0');

    if (cleanName.length < 2) {
      setErrorMsg('Item name must be at least 2 characters.');
      return;
    }
    if (cleanCode.length < 2) {
      setErrorMsg('Item code is required.');
      return;
    }
    const duplicate = existingItems.find(
      (i) => i.itemCode.toUpperCase() === cleanCode && i.id !== editingItem?.id
    );
    if (duplicate) {
      setErrorMsg(`Item code "${cleanCode}" already belongs to "${duplicate.name}".`);
      return;
    }
    if (!categoryId || !unitId || !locationId) {
      setErrorMsg('Please select a category, unit of measure, and storage location.');
      return;
    }
    if (Number.isNaN(qtyNum) || qtyNum < 0) {
      setErrorMsg('Quantity cannot be negative.');
      return;
    }
    if (Number.isNaN(reorderNum) || reorderNum < 0) {
      setErrorMsg('Reorder level cannot be negative.');
      return;
    }
    if (canViewCosts && (Number.isNaN(costNum) || costNum < 0)) {
      setErrorMsg('Unit cost cannot be negative.');
      return;
    }
    if (trackExpiry && !expiryDate) {
      setErrorMsg('Please provide an expiry date when expiry tracking is enabled.');
      return;
    }
    if (editingItem && qtyChanged && qtyChangeReason.trim().length < 3) {
      setErrorMsg('Please state a reason for changing the current stock quantity.');
      return;
    }
    if (!editingItem && !poFileDataUrl) {
      setErrorMsg('Uploading the Purchase Order (PO) document is mandatory when adding a new item.');
      return;
    }

    const catObj = categories.find((c) => c.id === categoryId);
    const unitObj = units.find((u) => u.id === unitId);
    const locObj = locations.find((l) => l.id === locationId);

    setSubmitting(true);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      const itemId =
        editingItem?.id ||
        `itm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      const payload: Record<string, unknown> = {
        id: itemId,
        itemCode: cleanCode,
        name: cleanName,
        categoryId,
        categoryName: catObj?.name || 'General',
        unitId,
        unitName: unitObj?.name || 'Unit',
        currentQty: qtyNum,
        reorderLevel: reorderNum,
        locationId,
        locationName: locObj?.name || 'Main Store',
        trackExpiry,
        isArchived: editingItem ? editingItem.isArchived : false,
        isSample: editingItem ? editingItem.isSample : false,
        orgId: 'council',
        createdByUid: editingItem ? editingItem.createdByUid : userProfile.uid,
        updatedByUid: userProfile.uid,
        createdAt: editingItem ? editingItem.createdAt : now,
        updatedAt: now,
      };

      const cleanPo = poNumber.trim().slice(0, 64);
      const cleanPoFileName = poFileName.trim().slice(0, 140);

      if (description.trim()) payload.description = description.trim().slice(0, 600);
      if (supplierName.trim()) payload.supplierName = supplierName.trim().slice(0, 120);
      if (cleanPo) payload.poNumber = cleanPo;
      if (cleanPoFileName) payload.poFileName = cleanPoFileName;
      if (poFileDataUrl) payload.poFileDataUrl = poFileDataUrl;
      if (trackExpiry && expiryDate) payload.expiryDate = expiryDate;
      if (photoUrl) payload.photoUrl = photoUrl;

      batch.set(doc(db, 'items', itemId), payload, { merge: false });

      if (canViewCosts || !editingItem) {
        batch.set(doc(db, 'itemCosts', itemId), {
          itemId,
          unitCost: canViewCosts ? costNum : 0,
          isSample: editingItem ? editingItem.isSample : false,
          orgId: 'council',
          updatedByUid: userProfile.uid,
          updatedAt: now,
        });
      }

      if (!editingItem && qtyNum > 0) {
        const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        batch.set(doc(db, 'stockMovements', movId), {
          id: movId,
          itemId,
          itemCode: cleanCode,
          itemName: cleanName,
          movementType: 'initial',
          quantityChange: qtyNum,
          previousQty: 0,
          newQty: qtyNum,
          unitName: unitObj?.name || 'Unit',
          ...(cleanPo ? { poNumber: cleanPo, referenceNo: cleanPo } : {}),
          ...(poFileDataUrl
            ? {
                poStatus: 'uploaded',
                poFileName: cleanPoFileName || 'purchase-order',
                poFileDataUrl,
              }
            : {}),
          reason: 'Opening balance on item registration',
          performedByUid: userProfile.uid,
          performedByName: userProfile.fullName,
          effectiveDate: new Date().toISOString().slice(0, 10),
          isSample: false,
          orgId: 'council',
          createdAt: now,
        });
      } else if (editingItem && qtyChanged) {
        const movId = `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        batch.set(doc(db, 'stockMovements', movId), {
          id: movId,
          itemId,
          itemCode: cleanCode,
          itemName: cleanName,
          movementType: 'adjustment',
          quantityChange: qtyNum - editingItem.currentQty,
          previousQty: editingItem.currentQty,
          newQty: qtyNum,
          unitName: unitObj?.name || 'Unit',
          reason: qtyChangeReason.trim(),
          performedByUid: userProfile.uid,
          performedByName: userProfile.fullName,
          effectiveDate: new Date().toISOString().slice(0, 10),
          isSample: false,
          orgId: 'council',
          createdAt: now,
        });
      }

      await batch.commit();

      await recordAuditLog({
        action: editingItem ? 'ITEM_UPDATED' : 'ITEM_CREATED',
        module: 'inventory',
        targetId: itemId,
        targetLabel: `${cleanCode} — ${cleanName}`,
        details: editingItem
          ? `Updated item details for ${cleanName} (${cleanCode}).`
          : `Created new inventory item ${cleanName} (${cleanCode}) with opening qty ${qtyNum}.`,
        actorUid: userProfile.uid,
        actorName: userProfile.fullName,
        actorRole: userProfile.role,
      });

      showToast(
        editingItem ? 'Item updated' : 'Item registered',
        'success',
        `${cleanCode} — ${cleanName}`
      );
      onClose();
    } catch (error) {
      handleFirestoreError(
        error,
        editingItem ? OperationType.UPDATE : OperationType.CREATE,
        `items/${editingItem?.id || 'new'}`
      );
    } finally {
      setSubmitting(false);
    }
  };

  const formId = 'inventory-item-drawer-form';

  return (
    <SideDrawer
      isOpen={isOpen}
      onClose={onClose}
      title={editingItem ? 'Edit Inventory Item' : 'Add New Inventory Item'}
      subtitle="Fields marked * are required. Item codes must be unique across the council store."
      size="xl"
      footer={
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            form={formId}
            disabled={submitting || poReading}
            className="rounded-lg bg-[#0F2A4A] px-5 py-2 text-xs font-semibold text-white hover:bg-[#163861] disabled:opacity-60"
          >
            {submitting
              ? 'Saving...'
              : editingItem
                ? 'Save Changes'
                : 'Create Inventory Item'}
          </button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="space-y-6">
        {errorMsg && (
          <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/50 dark:text-red-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
            <p>{errorMsg}</p>
          </div>
        )}

        {/* Section 1: Basic Identification */}
        <section className="space-y-4">
          <h3 className="border-b border-slate-100 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
            1. Item Identification
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Item Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. A4 Copy Paper 80gsm"
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Item Code *
              </label>
              <div className="mt-1.5 flex gap-1.5">
                <input
                  type="text"
                  required
                  value={itemCode}
                  onChange={(e) => setItemCode(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
                {!editingItem && (
                  <button
                    type="button"
                    onClick={handleRegenerateCode}
                    title="Auto-generate code"
                    className="rounded-lg border border-slate-200 px-2.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className="h-4 w-4" strokeWidth={1.75} />
                  </button>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">Unique SKU code.</p>
            </div>
          </div>
        </section>

        {/* Section 2: Classification & Stock Levels */}
        <section className="space-y-4">
          <h3 className="border-b border-slate-100 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
            2. Classification &amp; Stock Levels
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Category *
              </label>
              <select
                required
                value={categoryId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setCategoryId(nextId);
                  if (!editingItem) {
                    const cat = activeCategories.find((c) => c.id === nextId);
                    if (cat) {
                      setItemCode(
                        generateItemCode(
                          cat.name,
                          existingItems.map((i) => i.itemCode)
                        )
                      );
                    }
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {activeCategories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Unit of Measure *
              </label>
              <select
                required
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {activeUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Storage Location *
              </label>
              <select
                required
                value={locationId}
                onChange={(e) => setLocationId(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                {activeLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {editingItem ? 'Current Quantity *' : 'Opening Quantity *'}
              </label>
              <input
                type="number"
                min={0}
                step="1"
                required
                value={currentQty}
                onChange={(e) => setCurrentQty(e.target.value)}
                className="tabular-nums mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Reorder Level *
              </label>
              <input
                type="number"
                min={0}
                step="1"
                required
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value)}
                className="tabular-nums mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <p className="mt-1 text-[11px] text-slate-400">Triggers low-stock alert.</p>
            </div>

            {canViewCosts && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Unit Cost ({appConfig.currencySymbol})
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={unitCost}
                  onChange={(e) => setUnitCost(e.target.value)}
                  className="tabular-nums mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            )}
          </div>

          {qtyChanged && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 dark:border-amber-900/50 dark:bg-amber-950/30">
              <label className="block text-xs font-semibold text-amber-900 dark:text-amber-300">
                Quantity Change Reason *
              </label>
              <input
                type="text"
                required
                value={qtyChangeReason}
                onChange={(e) => setQtyChangeReason(e.target.value)}
                placeholder="e.g. Physical shelf recount correction"
                className="mt-1.5 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-amber-800 dark:bg-slate-950 dark:text-slate-100"
              />
              <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-400">
                Logged permanently in the stock movement ledger.
              </p>
            </div>
          )}
        </section>

        {/* Section 3: Procurement & Expiry */}
        <section className="space-y-4">
          <h3 className="border-b border-slate-100 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
            3. Procurement &amp; Expiry
          </h3>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Primary Supplier
              </label>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="e.g. Civic Stationery Co."
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                PO Number
              </label>
              <input
                type="text"
                maxLength={64}
                value={poNumber}
                onChange={(e) => setPoNumber(e.target.value)}
                placeholder="e.g. PO-2026-014"
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Expiry Tracking
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={trackExpiry}
                    onChange={(e) => setTrackExpiry(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-[#0F9D8A] focus:ring-[#0F9D8A]"
                  />
                  Enable
                </label>
              </div>
              <input
                type="date"
                disabled={!trackExpiry}
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 disabled:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:disabled:bg-slate-900"
              />
            </div>
          </div>

          {/* Purchase Order Document */}
          <div className="rounded-xl border border-slate-200 bg-[#F5F7FA] p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Purchase Order (PO) Document {!editingItem ? '*' : '(PDF max 240 KB or Image)'}
                </label>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {!editingItem
                    ? 'Mandatory when adding a new inventory item. Accepted: PDF (max 240 KB), JPG, PNG, WebP.'
                    : editingItem.poFileDataUrl
                      ? 'PO document is attached. Upload a new file to replace it.'
                      : 'Attach a supporting Purchase Order document (PDF max 240 KB or image).'}
                </p>
              </div>
              {poFileDataUrl ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                  Attached
                </span>
              ) : (
                !editingItem && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300">
                    Required
                  </span>
                )
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                <Upload className="h-4 w-4 text-[#0F9D8A]" strokeWidth={1.75} />
                <span>
                  {poReading
                    ? 'Reading file...'
                    : poFileDataUrl
                      ? 'Replace PO Document'
                      : 'Upload PO Document *'}
                </span>
                <input
                  type="file"
                  accept=".pdf,image/png,image/jpeg,image/webp"
                  onChange={handlePoFileUpload}
                  disabled={poReading}
                  className="sr-only"
                />
              </label>

              {poFileDataUrl && (
                <div className="flex min-w-0 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-1.5 text-xs text-slate-700 dark:border-emerald-900/60 dark:bg-slate-900 dark:text-slate-200">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-600" strokeWidth={1.75} />
                  <span className="max-w-[220px] truncate font-medium">
                    {poFileName || 'purchase-order'}
                  </span>
                  {!editingItem?.poFileDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setPoFileName('');
                        setPoFileDataUrl('');
                      }}
                      aria-label="Clear selected PO file"
                      className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-red-600 dark:hover:bg-slate-800"
                    >
                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Section 4: Notes & Photo */}
        <section className="space-y-4">
          <h3 className="border-b border-slate-100 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
            4. Specifications &amp; Photo
          </h3>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Description / Specifications
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional technical specs, pack size, or storage notes..."
              className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#0F9D8A] focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Item Photo (optional)
            </label>
            <div className="mt-1.5 flex items-center gap-4">
              {photoUrl ? (
                <div className="relative h-16 w-16 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                  <img
                    src={photoUrl}
                    alt={name || 'Item preview'}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    aria-label="Remove photo"
                    className="absolute right-1 top-1 rounded bg-slate-900/80 p-1 text-white hover:bg-red-600"
                  >
                    <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                  </button>
                </div>
              ) : null}

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                <Upload className="h-4 w-4 text-slate-500" strokeWidth={1.75} />
                {photoUrl ? 'Replace Photo' : 'Upload Photo'}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handlePhotoUpload}
                  className="hidden"
                />
              </label>
            </div>
          </div>
        </section>
      </form>
    </SideDrawer>
  );
}
