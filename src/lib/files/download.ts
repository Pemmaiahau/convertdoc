/**
 * Download / share helpers. Downloads use an <a download> click; on iOS
 * Safari that opens the Share sheet for most types, which is where
 * "Save to Photos" lives.
 */

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  // Give the browser a tick to start the download before revoking.
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 2000);
}

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** True when the Web Share API can share these files on this device. */
export function canShareFiles(files: File[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
  if (typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

/** Share files via the OS share sheet. Returns false if the user cancelled. */
export async function shareFiles(files: File[], title?: string): Promise<boolean> {
  try {
    await navigator.share({ files, title });
    return true;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return false;
    throw err;
  }
}

export function blobToFile(blob: Blob, name: string): File {
  return blob instanceof File && blob.name === name ? blob : new File([blob], name, { type: blob.type });
}
