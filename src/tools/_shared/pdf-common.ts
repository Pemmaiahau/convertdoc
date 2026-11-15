import type { ProcessContext, ProcessOutput, QueueItem } from '@/tools/types';
import { splitName } from '@/lib/filename';
import { pdfBlob } from '@/lib/pdf/engine';
import { parsePageRange } from '@/lib/page-range';
import { processImage } from '@/lib/image/engine';
import type { ImagePlacement } from '@/lib/pdf/types';
import { sniffFile } from '@/lib/files/sniff';
import { throwIfAborted } from '@/lib/workers/create';

export function pdfOutput(item: QueueItem, bytes: ArrayBuffer, note?: string, suffix = ''): ProcessOutput {
  const { base } = splitName(item.name);
  return { blob: pdfBlob(bytes), name: `${base}${suffix}.pdf`, note };
}

/** Parse an optional page selection; empty string = all (returns []). */
export function pagesFromRanges(ranges: string, pageCount: number): number[] {
  const text = ranges.trim();
  if (!text) return [];
  return parsePageRange(text, pageCount);
}

/**
 * Turn an image queue item into JPEG/PNG bytes pdf-lib can embed. JPEG and
 * PNG pass through untouched unless `recompress`; everything else (HEIC,
 * WebP, AVIF, GIF, BMP, TIFF, SVG) is converted through the image worker.
 */
export async function imageForPdf(item: QueueItem, ctx: ProcessContext, recompress: boolean, quality: number): Promise<ImagePlacement> {
  const type = await sniffFile(item.file);
  if (!recompress && (type === 'image/jpeg' || type === 'image/png') && item.width && item.height) {
    const bytes = await item.file.arrayBuffer();
    return { bytes, kind: type === 'image/jpeg' ? 'jpeg' : 'png', width: item.width, height: item.height };
  }
  const wantPng = !recompress && type !== 'image/jpeg' && type !== 'image/heic';
  const out = await processImage(
    item,
    {
      autoOrient: true,
      rotate: 0,
      flipH: false,
      flipV: false,
      output: {
        format: wantPng ? 'png' : 'jpeg',
        quality,
        lossless: false,
        background: '#ffffff',
        keepExif: false,
        pngOptimise: 0,
        icoSizes: [],
      },
      frames: 'first',
      stripMetadata: true,
    },
    ctx,
  );
  throwIfAborted(ctx.signal);
  return { bytes: await out.blob.arrayBuffer(), kind: wantPng ? 'png' : 'jpeg', width: out.width ?? 0, height: out.height ?? 0 };
}
