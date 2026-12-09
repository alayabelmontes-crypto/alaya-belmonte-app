import imageCompression from 'browser-image-compression';

import { FORM_CONFIG, FileKind } from './form-config';
import { PreparedFile } from './application.model';

/** A user-facing problem with a chosen file (shown as is). */
export class FilePrepError extends Error {
  constructor(readonly key: string) {
    super(key);
    this.name = 'FilePrepError';
  }
}

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export function acceptAttribute(accept: readonly FileKind[]): string {
  const parts: string[] = [];
  if (accept.includes('image')) parts.push('image/jpeg', 'image/png', 'image/webp');
  if (accept.includes('pdf')) parts.push('application/pdf');
  return parts.join(',');
}

async function startsWith(blob: Blob, bytes: number[], offset = 0): Promise<boolean> {
  const head = new Uint8Array(await blob.slice(offset, offset + bytes.length).arrayBuffer());
  return bytes.every((b, i) => head[i] === b);
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < buffer.length; i += chunk) {
    binary += String.fromCharCode(...buffer.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Compresses a photo to JPEG within the size limit (300 KB by default).
 * Runs on the main thread: the library's web worker would load code from a
 * CDN, which the app does not allow.
 */
async function compressImage(file: File, maxBytes: number): Promise<Blob> {
  const attempts = [
    { maxWidthOrHeight: 1600, initialQuality: 0.8 },
    { maxWidthOrHeight: 1280, initialQuality: 0.7 },
    { maxWidthOrHeight: 1024, initialQuality: 0.6 },
  ];
  for (const attempt of attempts) {
    const out = await imageCompression(file, {
      maxSizeMB: (maxBytes * 0.9) / (1024 * 1024),
      maxWidthOrHeight: attempt.maxWidthOrHeight,
      initialQuality: attempt.initialQuality,
      fileType: 'image/jpeg',
      useWebWorker: false,
    });
    if (out.size <= maxBytes) {
      return out;
    }
  }
  throw new FilePrepError('apply.file.tooLargeImage');
}

/**
 * Checks and prepares a chosen file for upload: photos are compressed to
 * JPEG; PDFs are checked for type, signature and size. Nothing is uploaded here.
 */
export async function prepareFile(file: File, accept: readonly FileKind[]): Promise<PreparedFile> {
  const limits = FORM_CONFIG.limits;
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (isPdf) {
    if (!accept.includes('pdf')) {
      throw new FilePrepError('apply.file.photosOnly');
    }
    if (file.size > limits.pdfMaxMb * 1024 * 1024) {
      throw new FilePrepError('apply.file.tooLargePdf');
    }
    if (!(await startsWith(file, [0x25, 0x50, 0x44, 0x46, 0x2d]))) {
      throw new FilePrepError('apply.file.notPdf');
    }
    return { name: file.name, mimeType: 'application/pdf', dataBase64: await blobToBase64(file), sizeBytes: file.size };
  }
  if (!accept.includes('image') || !(IMAGE_TYPES.includes(file.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name))) {
    throw new FilePrepError(accept.includes('pdf') ? 'apply.file.wrongType' : 'apply.file.photosOnly');
  }
  let compressed: Blob;
  try {
    compressed = await compressImage(file, limits.imageMaxKb * 1024);
  } catch (err) {
    if (err instanceof FilePrepError) throw err;
    throw new FilePrepError('apply.file.unreadable');
  }
  if (!(await startsWith(compressed, [0xff, 0xd8, 0xff]))) {
    throw new FilePrepError('apply.file.unreadable');
  }
  const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
  return {
    name,
    mimeType: 'image/jpeg',
    dataBase64: await blobToBase64(compressed),
    sizeBytes: compressed.size,
    previewUrl: URL.createObjectURL(compressed),
  };
}
