/**
 * Main-thread side of the PDF pipeline: worker pool and small helpers.
 */
import { proxy, transfer, type Remote } from 'comlink';
import { WorkerPool } from '../workers/create';
import type { PdfWorkerApi } from './pdf.worker';
import type { PdfInfo } from './types';

let pool: WorkerPool<PdfWorkerApi> | undefined;

export function getPdfWorker(): Remote<PdfWorkerApi> {
  pool ??= new WorkerPool<PdfWorkerApi>(() => new Worker(new URL('./pdf.worker.ts', import.meta.url), { type: 'module' }), 2);
  return pool.get();
}

export function disposePdfWorkers() {
  pool?.dispose();
  pool = undefined;
}

const infoCache = new WeakMap<File, Promise<PdfInfo>>();

/** Cached per File object. */
export function pdfInfo(file: File): Promise<PdfInfo> {
  let p = infoCache.get(file);
  if (!p) {
    p = file.arrayBuffer().then((bytes) => getPdfWorker().info(transfer(bytes, [bytes])));
    infoCache.set(file, p);
  }
  return p;
}

export const progressProxy = (fn: (p: number) => void) => proxy(fn);

export function pdfBlob(bytes: ArrayBuffer): Blob {
  return new Blob([bytes], { type: 'application/pdf' });
}
