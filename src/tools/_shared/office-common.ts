import type { ProcessContext, ProcessOutput, QueueItem } from '@/tools/types';
import { splitName } from '@/lib/filename';
import { assertOfficeInput } from '@/lib/office/classify';
import { browserEngine, type BrowserConvertOptions } from '@/lib/office/browser-engine';
import type { OfficeInput, OfficeOutput } from '@/lib/office/types';
import { processImage } from '@/lib/image/engine';
import { throwIfAborted } from '@/lib/workers/create';

/** Run the browser converter for a queue item and shape the output. */
export async function convertItem(item: QueueItem, allowed: OfficeInput[], output: OfficeOutput, options: BrowserConvertOptions, ctx: ProcessContext): Promise<ProcessOutput> {
  const input = await assertOfficeInput(item.file, allowed);
  throwIfAborted(ctx.signal);
  const opts: BrowserConvertOptions = { ...options, signal: ctx.signal, imageToJpeg };
  const result = await browserEngine.convert(item.file, input, output, opts, (p) => ctx.onProgress(p));
  throwIfAborted(ctx.signal);
  const { base } = splitName(item.name);
  return { blob: result.blob, name: `${base}.${result.ext}`, note: result.note, text: result.text };
}

/** Convert an arbitrary image blob to JPEG bytes via the image worker (for PPTX pictures). */
export async function imageToJpeg(blob: Blob, name: string): Promise<ArrayBuffer> {
  const file = new File([blob], name.split('/').pop() ?? 'image', { type: blob.type });
  const item: QueueItem = { id: 'tmp', file, name: file.name, size: file.size, type: file.type, status: 'processing', progress: 0, addedAt: Date.now() };
  const out = await processImage(
    item,
    {
      autoOrient: true,
      rotate: 0,
      flipH: false,
      flipV: false,
      output: { format: 'jpeg', quality: 85, lossless: false, background: '#ffffff', keepExif: false, pngOptimise: 0, icoSizes: [] },
      frames: 'first',
      stripMetadata: true,
    },
    { signal: new AbortController().signal, onProgress: () => {}, index: 0, namePattern: '{name}' },
  );
  return out.blob.arrayBuffer();
}
