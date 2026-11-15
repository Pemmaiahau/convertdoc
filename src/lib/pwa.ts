/**
 * PWA helpers used by islands: service-worker messaging, shared-file handoff
 * (Web Share Target), install prompt.
 */

export const SHARE_CACHE = 'pf-share';

export function swSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof caches !== 'undefined';
}

async function activeWorker(): Promise<ServiceWorker | null> {
  if (!swSupported()) return null;
  const reg = await navigator.serviceWorker.ready.catch(() => undefined);
  return reg?.active ?? navigator.serviceWorker.controller ?? null;
}

/** Ask the worker to fetch every lazy asset so all tools work offline. */
export async function cacheAllTools(onProgress: (done: number, total: number) => void): Promise<void> {
  const sw = await activeWorker();
  if (!sw) throw new Error('Service worker not available');
  await new Promise<void>((resolve, reject) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => {
      const d = e.data as { done?: number; total?: number; complete?: boolean; error?: string };
      if (d.error) reject(new Error(d.error));
      else if (d.complete) resolve();
      else if (typeof d.done === 'number' && typeof d.total === 'number') onProgress(d.done, d.total);
    };
    sw.postMessage({ type: 'CACHE_ALL' }, [ch.port2]);
  });
}

export async function offlineStatus(): Promise<{ cached: number; total: number; version: string } | null> {
  const sw = await activeWorker();
  if (!sw) return null;
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const t = setTimeout(() => resolve(null), 3000);
    ch.port1.onmessage = (e) => {
      clearTimeout(t);
      resolve(e.data);
    };
    sw.postMessage({ type: 'OFFLINE_STATUS' }, [ch.port2]);
  });
}

/** Files handed over by the Share Target (or the /share chooser). */
export async function takeSharedFiles(): Promise<File[]> {
  if (typeof caches === 'undefined') return [];
  const cache = await caches.open(SHARE_CACHE);
  const keys = await cache.keys();
  const files: File[] = [];
  for (const key of [...keys].sort((a: Request, b: Request) => a.url.localeCompare(b.url))) {
    const res = await cache.match(key);
    if (!res) continue;
    const name = decodeURIComponent(res.headers.get('x-file-name') || 'shared');
    const type = res.headers.get('content-type') || '';
    files.push(new File([await res.blob()], name, { type }));
  }
  return files;
}

export async function peekSharedFiles(): Promise<File[]> {
  return takeSharedFiles();
}

export async function clearSharedFiles(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await caches.delete(SHARE_CACHE);
}

/** Store files for a tool page to pick up (used by the /share chooser and drag-to-other-tool). */
export async function stashSharedFiles(files: File[]): Promise<void> {
  const cache = await caches.open(SHARE_CACHE);
  const keys = await cache.keys();
  await Promise.all(keys.map((k) => cache.delete(k)));
  await Promise.all(
    files.map((file, i) =>
      cache.put(new Request(`/pf-share/${i}`), new Response(file, { headers: { 'content-type': file.type || 'application/octet-stream', 'x-file-name': encodeURIComponent(file.name) } })),
    ),
  );
}

export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<(available: boolean) => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    listeners.forEach((l) => l(true));
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    listeners.forEach((l) => l(false));
  });
}

export function onInstallAvailable(listener: (available: boolean) => void): () => void {
  listeners.add(listener);
  listener(!!deferredPrompt);
  return () => listeners.delete(listener);
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  await deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  listeners.forEach((l) => l(false));
  return outcome;
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
