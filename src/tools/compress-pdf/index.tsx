import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { Segmented } from '@/components/ui/Field';
import { disposePdfWorkers, getPdfWorker, progressProxy } from '@/lib/pdf/engine';
import type { CompressPreset } from '@/lib/pdf/types';
import { throwIfAborted } from '@/lib/workers/create';
import { pdfOutput } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export interface CompressPdfOptions {
  preset: CompressPreset;
}

export const compressPdfEngine: ToolEngine<CompressPdfOptions> = {
  id: 'compress-pdf',
  defaultOptions: { preset: 'medium' },
  async process(item: QueueItem, options: CompressPdfOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const bytes = await item.file.arrayBuffer();
    const r = await getPdfWorker().compress(transfer(bytes, [bytes]), options.preset ?? 'medium', progressProxy(ctx.onProgress));
    throwIfAborted(ctx.signal);
    if (r.bytes.byteLength >= item.size) {
      return { blob: item.file, name: item.name, note: 'Already compact – original kept' };
    }
    return pdfOutput(item, r.bytes, `${r.imagesProcessed} image${r.imagesProcessed === 1 ? '' : 's'} recompressed`);
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, locale }: OptionsPanelProps<CompressPdfOptions>) {
  const s = pdfStrings(locale);
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label={s.compressLevel}
        value={options.preset ?? 'medium'}
        onChange={(preset) => onChange({ preset })}
        options={[
          { value: 'low', label: s.low },
          { value: 'medium', label: s.medium },
          { value: 'high', label: s.high },
        ]}
        data-testid="compress-preset"
      />
      <p className="text-xs text-fg-subtle">{s.compressNote}</p>
    </div>
  );
}

const module: ToolModule<CompressPdfOptions> = { engine: compressPdfEngine, OptionsPanel: Panel };
export default module;
