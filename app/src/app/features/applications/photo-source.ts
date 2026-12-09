import { Capacitor } from '@capacitor/core';

/**
 * Photos from the camera or gallery. In the Android app this uses the
 * Capacitor Camera plugin; on the web the page uses a normal file input
 * (which on phones also offers the camera).
 */
export const nativePhotos = (): boolean => Capacitor.isNativePlatform();

async function uriToFile(webPath: string, name: string): Promise<File> {
  const blob = await (await fetch(webPath)).blob();
  return new File([blob], name, { type: blob.type || 'image/jpeg' });
}

export async function takePhotoNative(): Promise<File | null> {
  const { Camera } = await import('@capacitor/camera');
  try {
    const result = await Camera.takePhoto({ quality: 80 });
    return result.webPath ? uriToFile(result.webPath, 'photo.jpg') : null;
  } catch {
    // Cancelled by the user.
    return null;
  }
}

export async function choosePhotosNative(limit: number): Promise<File[]> {
  const { Camera } = await import('@capacitor/camera');
  try {
    const { results } = await Camera.chooseFromGallery({ allowMultipleSelection: limit > 1, limit });
    const files: File[] = [];
    for (const [i, r] of results.slice(0, limit).entries()) {
      if (r.webPath) files.push(await uriToFile(r.webPath, `photo-${i + 1}.jpg`));
    }
    return files;
  } catch {
    return [];
  }
}
