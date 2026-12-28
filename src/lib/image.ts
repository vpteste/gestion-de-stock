import { AppError } from './errors';

export interface CompressImageOptions {
  /** Côté le plus long de l'image produite, en pixels. */
  maxSize: number;
  /** Qualité JPEG entre 0 et 1 (ignorée en PNG). */
  quality?: number;
  /** Format de sortie. JPEG pour les photos, PNG pour les logos. */
  mime?: 'image/jpeg' | 'image/png';
}

const MAX_SOURCE_BYTES = 12 * 1024 * 1024;

async function loadBitmap(file: File): Promise<{ width: number; height: number; source: CanvasImageSource; release: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return { width: bitmap.width, height: bitmap.height, source: bitmap, release: () => bitmap.close() };
    } catch {
      // Repli sur l'élément Image ci-dessous.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('decode'));
      element.src = url;
    });
    return { width: image.naturalWidth, height: image.naturalHeight, source: image, release: () => URL.revokeObjectURL(url) };
  } catch {
    URL.revokeObjectURL(url);
    throw new AppError('VALIDATION', 'Impossible de lire cette image. Choisissez un fichier JPG ou PNG.');
  }
}

/**
 * Redimensionne et compresse une photo côté client, puis renvoie une data URL.
 * Utilisée pour les photos produits et le logo, stockés directement dans IndexedDB.
 */
export async function compressImageFile(file: File, options: CompressImageOptions): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new AppError('VALIDATION', 'Le fichier sélectionné n’est pas une image.');
  }
  if (file.size > MAX_SOURCE_BYTES) {
    throw new AppError('VALIDATION', 'L’image est trop lourde (12 Mo maximum).');
  }
  const mime = options.mime ?? 'image/jpeg';
  const quality = options.quality ?? 0.82;
  let bitmap: Awaited<ReturnType<typeof loadBitmap>>;
  try {
    bitmap = await loadBitmap(file);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('VALIDATION', 'Impossible de lire cette image. Choisissez un fichier JPG ou PNG.');
  }
  try {
    if (bitmap.width <= 0 || bitmap.height <= 0) throw new AppError('VALIDATION', 'L’image est vide ou corrompue.');
    const scale = Math.min(1, options.maxSize / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new AppError('VALIDATION', 'Votre navigateur ne permet pas de traiter cette image.');
    if (mime === 'image/jpeg') {
      context.fillStyle = '#FFFFFF';
      context.fillRect(0, 0, width, height);
    }
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap.source, 0, 0, width, height);
    const dataUrl = canvas.toDataURL(mime, mime === 'image/jpeg' ? quality : undefined);
    if (!dataUrl.startsWith('data:image/')) {
      throw new AppError('VALIDATION', 'Le format de cette image n’est pas pris en charge.');
    }
    return dataUrl;
  } finally {
    bitmap.release();
  }
}
