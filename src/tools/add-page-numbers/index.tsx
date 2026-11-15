import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { Input, Select, Slider } from '@/components/ui/Field';
import { disposePdfWorkers, getPdfWorker, pdfInfo } from '@/lib/pdf/engine';
import { mmToPt } from '@/lib/pdf/page-sizes';
import type { NumberPosition } from '@/lib/pdf/types';
import { throwIfAborted } from '@/lib/workers/create';
import { pagesFromRanges, pdfOutput } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export interface PageNumbersUiOptions {
  position: NumberPosition;
  format: string;
  fontSize: number;
  marginMm: number;
  start: number;
  pages: string;
  color: string;
}

export const defaultPageNumbersOptions: PageNumbersUiOptions = {
  position: 'bottom-center',
  format: '{n}',
  fontSize: 11,
  marginMm: 12,
  start: 1,
  pages: '',
  color: '#000000',
};

export const pageNumbersEngine: ToolEngine<PageNumbersUiOptions> = {
  id: 'add-page-numbers',
  defaultOptions: defaultPageNumbersOptions,
  async process(item: QueueItem, options: PageNumbersUiOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultPageNumbersOptions, ...options };
    const info = await pdfInfo(item.file);
    const bytes = await item.file.arrayBuffer();
    ctx.onProgress(30);
    const out = await getPdfWorker().pageNumbers(transfer(bytes, [bytes]), {
      position: o.position,
      format: o.format || '{n}',
      fontSize: o.fontSize,
      margin: mmToPt(o.marginMm),
      start: o.start,
      pages: pagesFromRanges(o.pages, info.pages),
      color: o.color,
    });
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    return pdfOutput(item, out);
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, locale }: OptionsPanelProps<PageNumbersUiOptions>) {
  const s = pdfStrings(locale);
  const o = { ...defaultPageNumbersOptions, ...options };
  const set = (patch: Partial<PageNumbersUiOptions>) => onChange({ ...o, ...patch });
  const positions: { value: NumberPosition; label: string }[] = [
    { value: 'bottom-center', label: `${s.posBottomLeft.split(' ')[0]} · ${s.posCenter}` },
    { value: 'bottom-left', label: s.posBottomLeft },
    { value: 'bottom-right', label: s.posBottomRight },
    { value: 'top-center', label: `${s.posTopLeft.split(' ')[0]} · ${s.posCenter}` },
    { value: 'top-left', label: s.posTopLeft },
    { value: 'top-right', label: s.posTopRight },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Select label={s.position} value={o.position} options={positions} onChange={(e) => set({ position: e.target.value as NumberPosition })} data-testid="number-position" />
      <Input label={s.format} value={o.format} onChange={(e) => set({ format: e.target.value })} help={s.formatHelp} data-testid="number-format" />
      <Slider label={s.fontSize} value={o.fontSize} min={6} max={36} onChange={(v) => set({ fontSize: v })} />
      <div className="grid grid-cols-2 gap-2">
        <Input label={s.margin} type="number" inputMode="decimal" min={0} value={o.marginMm} onChange={(e) => set({ marginMm: Math.max(0, Number(e.target.value) || 0) })} />
        <Input label={s.startAt} type="number" inputMode="numeric" value={o.start} onChange={(e) => set({ start: Number(e.target.value) || 1 })} />
      </div>
      <Input label={s.color} type="color" value={o.color} onChange={(e) => set({ color: e.target.value })} className="h-11 w-full cursor-pointer p-1" />
      <Input label={s.pagesLabel} value={o.pages} onChange={(e) => set({ pages: e.target.value })} help={s.pagesHelp} />
    </div>
  );
}

const module: ToolModule<PageNumbersUiOptions> = { engine: pageNumbersEngine, OptionsPanel: Panel };
export default module;
