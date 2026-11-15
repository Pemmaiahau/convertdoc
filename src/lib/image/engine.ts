/**
 * Main-thread side of the image pipeline: owns the worker pool, rasterises
 * SVG (needs the DOM), transfers bytes, and converts worker output into the
 * ProcessOutput the file queue expects. Every image tool builds on this.
 */
import { proxy, transfer } from 'comlink';
import type { ProcessContext, ProcessOutput, QueueItem } from '@/tools/types';
import { WorkerPool, throwIfAborted } from '../workers/create';
import { splitName } from '../filename';
import type { ImageWorkerApi } from './image.worker';
import { rasterizeSvg } from './svg';
import type { ImageJob, JobSource, ProbeResult } from './types';

let pool: WorkerPool<ImageWorkerApi> | undefined;

export function getImageWorker() {
  pool ??= new WorkerPool<ImageWorkerApi>(() => new Worker(new URL('./image.worker.ts', import.meta.url), { type: 'module' }), 2);
  return pool.get();
}

export function disposeImageWorkers() {
  pool?.dispose();
  pool = undefined;
}

const isSvg = (file: File) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);

async function toSource(file: File, svgSize?: { width?: number; height?: number }): Promise<JobSource> {
  if (isSvg(file)) {
    const raw = await rasterizeSvg(file, svgSize);
    return { kind: 'raw', image: raw, type: 'image/svg+xml', name: file.name };
  }
  const bytes = await file.arrayBuffer();
  return { kind: 'bytes', bytes, type: file.type, name: file.name };
}

/** Probe dimensions/orientation/DPI for a file (SVG is measured on the main thread). */
export async function probeFile(file: File): Promise<ProbeResult> {
  if (isSvg(file)) {
    const raw = await rasterizeSvg(file);
    return { width: raw.width, height: raw.height, type: 'image/svg+xml', frames: 1, hasAlpha: true };
  }
  const bytes = await file.arrayBuffer();
  return getImageWorker().probe(transfer(bytes, [bytes]), file.name);
}

export async function readExif(file: File) {
  const bytes = await file.arrayBuffer();
  return getImageWorker().readExif(transfer(bytes, [bytes]));
}

/**
 * Run a job for a queue item and shape the result for the queue.
 * `svgSize` lets resize-style tools rasterise SVG directly at the target size.
 */
export async function processImage(item: QueueItem, job: ImageJob, ctx: ProcessContext, svgSize?: { width?: number; height?: number }): Promise<ProcessOutput> {
  throwIfAborted(ctx.signal);
  const source = await toSource(item.file, svgSize);
  throwIfAborted(ctx.signal);
  const api = getImageWorker();
  const transferables = source.kind === 'bytes' ? [source.bytes] : [source.image.data.buffer as ArrayBuffer];
  const out = await api.run(transfer(source, transferables), job, proxy((p: number) => ctx.onProgress(p)));
  throwIfAborted(ctx.signal);
  const { base } = splitName(item.name);
  const blob = new Blob([out.bytes], { type: out.mime });
  return {
    blob,
    name: `${base}.${out.ext}`,
    width: out.width || undefined,
    height: out.height || undefined,
    note: [out.quality != null ? `Quality ${out.quality}` : null, out.note ?? null].filter(Boolean).join(' · ') || undefined,
    extras: out.extras?.map((e) => ({ blob: new Blob([e.bytes], { type: e.mime }), name: `${base}${e.suffix}.${e.ext}` })),
  };
}
