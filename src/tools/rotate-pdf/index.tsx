import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { Input, Segmented } from '@/components/ui/Field';
import { disposePdfWorkers, getPdfWorker, pdfInfo } from '@/lib/pdf/engine';
import { throwIfAborted } from '@/lib/workers/create';
import { pagesFromRanges, pdfOutput } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export interface RotatePdfOptions {
  degrees: 90 | 180 | 270;
  pages: string;
}

export const rotatePdfEngine: ToolEngine<RotatePdfOptions> = {
  id: 'rotate-pdf',
  defaultOptions: { degrees: 90, pages: '' },
  async process(item: QueueItem, options: RotatePdfOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const info = await pdfInfo(item.file);
    const pages = pagesFromRanges(options.pages ?? '', info.pages);
    const bytes = await item.file.arrayBuffer();
    ctx.onProgress(30);
    const out = await getPdfWorker().rotate(transfer(bytes, [bytes]), options.degrees ?? 90, pages);
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    return pdfOutput(item, out, `${options.degrees}° · ${pages.length || info.pages} pages`);
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, locale }: OptionsPanelProps<RotatePdfOptions>) {
  const s = pdfStrings(locale);
  const o: RotatePdfOptions = { degrees: options.degrees ?? 90, pages: options.pages ?? '' };
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.rotation}
        value={String(o.degrees) as '90' | '180' | '270'}
        onChange={(v) => onChange({ pages: o.pages, degrees: Number(v) as RotatePdfOptions['degrees'] })}
        options={[
          { value: '90', label: '90°' },
          { value: '180', label: '180°' },
          { value: '270', label: '270°' },
        ]}
      />
      <Input label={s.pagesLabel} value={o.pages} onChange={(e) => onChange({ degrees: o.degrees, pages: e.target.value })} help={s.pagesHelp} data-testid="pages" />
    </div>
  );
}

const module: ToolModule<RotatePdfOptions> = { engine: rotatePdfEngine, OptionsPanel: Panel };
export default module;
