import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { disposePdfWorkers, getPdfWorker, pdfBlob, progressProxy } from '@/lib/pdf/engine';
import { sniffFile } from '@/lib/files/sniff';
import { splitName } from '@/lib/filename';
import { throwIfAborted } from '@/lib/workers/create';
import { imageForPdf } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export interface MergeOptions {
  /** Placeholder for future per-file page ranges. */
  outputName: string;
}

export const mergeEngine: ToolEngine<MergeOptions> = {
  id: 'merge-pdf',
  defaultOptions: { outputName: 'merged' },
  async process(item, options, ctx) {
    return this.processBatch!([item], options, ctx);
  },
  async processBatch(items: QueueItem[], options: MergeOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const docs: { bytes: ArrayBuffer; kind: 'pdf' | 'jpeg' | 'png' }[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      throwIfAborted(ctx.signal);
      const type = await sniffFile(item.file);
      if (type === 'application/pdf') {
        docs.push({ bytes: await item.file.arrayBuffer(), kind: 'pdf' });
      } else {
        const im = await imageForPdf(item, { ...ctx, onProgress: () => {} }, false, 85);
        docs.push({ bytes: im.bytes, kind: im.kind });
      }
      ctx.onProgress(Math.round(((i + 1) / items.length) * 40));
    }
    const bytes = await getPdfWorker().merge(
      transfer(docs, docs.map((d) => d.bytes)),
      progressProxy((p) => ctx.onProgress(40 + Math.round(p * 0.6))),
    );
    throwIfAborted(ctx.signal);
    const base = options.outputName?.trim() || splitName(items[0]!.name).base;
    return { blob: pdfBlob(bytes), name: `${base}.pdf`, note: `${items.length} files merged` };
  },
  dispose: disposePdfWorkers,
};

function Panel({ locale }: OptionsPanelProps<MergeOptions>) {
  const s = pdfStrings(locale);
  return <p className="text-xs text-fg-subtle">{s.mergeHint}</p>;
}

const module: ToolModule<MergeOptions> = { engine: mergeEngine, OptionsPanel: Panel };
export default module;
