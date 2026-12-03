import { compressImageToDataUrl } from '@/src/utils/imageCompress';

/**
 * Reads a PDF or image file (PNG, JPG, WebP) into a bounded Data URL suitable
 * for storing inside a Firestore document (max ~340 KB encoded).
 */
export async function readDocumentToDataUrl(
  file: File,
  documentLabel = 'document'
): Promise<{ fileName: string; dataUrl: string }> {
  const lower = file.name.toLowerCase();
  const isImage = file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(lower);
  const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');

  if (isImage) {
    const dataUrl = await compressImageToDataUrl(file, 960, 0.78);
    if (dataUrl.length > 340000) {
      throw new Error(
        `Image ${documentLabel} is too large after compression. Please choose a smaller image.`
      );
    }
    return { fileName: file.name.slice(0, 140), dataUrl };
  }

  if (isPdf) {
    if (file.size > 240 * 1024) {
      throw new Error(
        `PDF file exceeds 240 KB. Please upload a smaller PDF or a photo/scan (JPG/PNG) of the ${documentLabel}.`
      );
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error(`Failed to read the selected PDF ${documentLabel}.`));
      reader.onload = () => resolve(String(reader.result || ''));
      reader.readAsDataURL(file);
    });
    if (!dataUrl || dataUrl.length > 340000) {
      throw new Error(
        `Encoded PDF exceeds size limit. Please upload a smaller PDF or JPG/PNG scan of the ${documentLabel}.`
      );
    }
    return { fileName: file.name.slice(0, 140), dataUrl };
  }

  throw new Error(
    `Unsupported file format. Please upload a PDF, PNG, JPG, or WebP ${documentLabel}.`
  );
}
