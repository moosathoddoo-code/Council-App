import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
} from 'firebase/storage';
import { auth, storage } from '@/src/firebase/client';

export type StorageFolder =
  | 'purchase-orders'
  | 'stock-requests'
  | 'item-photos'
  | 'branding';

export interface UploadedDocumentMeta {
  fileName: string;
  storagePath: string;
  downloadUrl: string;
  mimeType: string;
  sizeBytes: number;
}

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_DOCUMENT_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
]);

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

function inferMimeType(file: File): string {
  if (file.type) return file.type;
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  return 'application/octet-stream';
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 100);
  return cleaned || 'document';
}

export function validateUploadFile(
  file: File,
  options: { imagesOnly?: boolean; maxBytes?: number } = {}
): { mimeType: string } {
  const mimeType = inferMimeType(file);
  const allowedSet = options.imagesOnly ? ALLOWED_IMAGE_TYPES : ALLOWED_DOCUMENT_TYPES;
  const maxBytes = options.maxBytes ?? (options.imagesOnly ? MAX_IMAGE_BYTES : MAX_DOCUMENT_BYTES);

  if (!allowedSet.has(mimeType)) {
    throw new Error(
      options.imagesOnly
        ? 'Unsupported image format. Please upload PNG, JPG, or WebP.'
        : 'Unsupported file format. Allowed formats: PDF, PNG, JPG, WebP, DOCX, XLSX.'
    );
  }
  if (file.size <= 0) {
    throw new Error('The selected file is empty.');
  }
  if (file.size > maxBytes) {
    const mb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(`File exceeds the maximum allowed size of ${mb} MB.`);
  }
  return { mimeType };
}

/**
 * Uploads a validated document or image to organized Firebase Storage folders.
 * Does NOT store Base64 payloads inside Firestore documents.
 */
export async function uploadCouncilFile(params: {
  file: File;
  folder: StorageFolder;
  recordId: string;
  imagesOnly?: boolean;
}): Promise<UploadedDocumentMeta> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('You must be signed in before uploading files.');
  }

  const { mimeType } = validateUploadFile(params.file, {
    imagesOnly: params.imagesOnly,
  });

  const safeRecordId = params.recordId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'general';
  const safeName = sanitizeFileName(params.file.name);
  const storagePath = `council/${params.folder}/${safeRecordId}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, storagePath);

  try {
    await uploadBytes(storageRef, params.file, {
      contentType: mimeType,
      customMetadata: {
        uploadedByUid: currentUser.uid,
        recordId: safeRecordId,
        originalName: params.file.name.slice(0, 140),
      },
    });
    const downloadUrl = await getDownloadURL(storageRef);
    return {
      fileName: params.file.name.slice(0, 140),
      storagePath,
      downloadUrl,
      mimeType,
      sizeBytes: params.file.size,
    };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (code === 'storage/unauthorized') {
      throw new Error(
        'Upload blocked by Firebase Storage security rules. Ensure your account is active and Storage rules are deployed.'
      );
    }
    if (code === 'storage/retry-limit-exceeded' || code === 'storage/canceled') {
      throw new Error('File upload timed out or was cancelled. Please check your connection and try again.');
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Firebase Storage upload failed (${msg}). Verify Firebase Storage is enabled in your Firebase Console.`
    );
  }
}

/**
 * Best-effort cleanup of an uploaded file when a paired Firestore transaction fails,
 * preventing orphaned files in Storage.
 */
export async function deleteStorageObjectSafe(storagePath?: string): Promise<void> {
  if (!storagePath) return;
  try {
    await deleteObject(ref(storage, storagePath));
  } catch {
    // Ignore cleanup errors (e.g., already deleted or insufficient cleanup perms)
  }
}

/**
 * Resolves a viewable/downloadable URL from either a Firebase Storage URL or legacy Base64 data URL.
 */
export function resolveDocumentUrl(params: {
  storageUrl?: string;
  legacyDataUrl?: string;
}): string | null {
  if (params.storageUrl && /^https?:\/\//i.test(params.storageUrl)) {
    return params.storageUrl;
  }
  if (params.legacyDataUrl && /^data:(application\/pdf|image\/(png|jpeg|jpg|webp));base64,/i.test(params.legacyDataUrl)) {
    return params.legacyDataUrl;
  }
  return null;
}
