/**
 * Rough device-memory guard. `navigator.deviceMemory` exists only in
 * Chromium (in GiB, capped at 8). iOS Safari gives nothing, so we assume a
 * conservative budget there: large canvases crash Safari around 256 MP.
 */
export function deviceMemoryGiB(): number | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined;
}

/** Bytes we consider safe to hold in memory at once for a batch. */
export function memoryBudgetBytes(): number {
  const gib = deviceMemoryGiB();
  // Decoded images are ~4 bytes/pixel; keep plenty of headroom.
  if (gib == null) return 512 * 1024 * 1024; // unknown (Safari/Firefox): 512 MB
  return Math.max(256, Math.min(gib * 256, 2048)) * 1024 * 1024; // 25% of RAM, 256 MB..2 GB
}

export function exceedsMemoryBudget(totalBytes: number): boolean {
  return totalBytes > memoryBudgetBytes();
}

/** Preferred number of parallel workers for this device. */
export function workerConcurrency(): number {
  if (typeof navigator === 'undefined') return 1;
  const cores = navigator.hardwareConcurrency || 2;
  const gib = deviceMemoryGiB() ?? 4;
  return Math.max(1, Math.min(4, Math.floor(cores / 2), Math.floor(gib)));
}
