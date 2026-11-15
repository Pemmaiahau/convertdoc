import { useEffect, useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { Input, Segmented, Switch } from '@/components/ui/Field';
import { SelectGrid } from '@/components/pdf/PageGrid';
import { interpolate } from '@/i18n';
import { disposePdfWorkers, getPdfWorker, pdfBlob, pdfInfo, progressProxy } from '@/lib/pdf/engine';
import { groupSuffix, planSplit, validateRanges, type SplitMode } from '@/lib/pdf/split-plan';
import { splitName } from '@/lib/filename';
import { throwIfAborted } from '@/lib/workers/create';
import { KB } from '@/tools/types';
import { pdfStrings } from '../_shared/pdf-strings';

export interface SplitOptionsUi {
  mode: SplitMode;
  ranges: string;
  n: number;
  selected: Record<string, number[]>;
  separate: boolean;
  maxKb: number;
}

export const defaultSplitOptions: SplitOptionsUi = { mode: 'ranges', ranges: '1-2', n: 2, selected: {}, separate: false, maxKb: 1024 };

export const splitEngine: ToolEngine<SplitOptionsUi> = {
  id: 'split-pdf',
  defaultOptions: defaultSplitOptions,
  async process(item: QueueItem, options: SplitOptionsUi, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultSplitOptions, ...options };
    const info = await pdfInfo(item.file);
    const bytes = await item.file.arrayBuffer();
    const api = getPdfWorker();
    const { base } = splitName(item.name);
    let parts: ArrayBuffer[];
    let groups: number[][];
    if (o.mode === 'size') {
      const r = await api.splitBySize(transfer(bytes, [bytes]), Math.max(1, o.maxKb) * KB, progressProxy(ctx.onProgress));
      parts = r.parts;
      groups = r.groups;
    } else {
      groups = planSplit({ mode: o.mode, ranges: o.ranges, n: o.n, selected: o.selected[item.id] ?? [], separate: o.separate, maxBytes: 0 }, info.pages);
      parts = await api.split(transfer(bytes, [bytes]), groups, progressProxy(ctx.onProgress));
    }
    throwIfAborted(ctx.signal);
    const files = parts.map((p, i) => ({ blob: pdfBlob(p), name: `${base}-${groupSuffix(groups[i]!)}.pdf` }));
    const [first, ...rest] = files;
    return { blob: first!.blob, name: first!.name, extras: rest, note: `${files.length} file${files.length > 1 ? 's' : ''}` };
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, items, locale }: OptionsPanelProps<SplitOptionsUi>) {
  const s = pdfStrings(locale);
  const o = { ...defaultSplitOptions, ...options };
  const set = (patch: Partial<SplitOptionsUi>) => onChange({ ...o, ...patch });
  const item = items[0];
  const [pages, setPages] = useState<number>(0);
  useEffect(() => {
    if (!item) return;
    pdfInfo(item.file)
      .then((i) => setPages(i.pages))
      .catch(() => setPages(0));
  }, [item]);
  const rangeError = o.mode === 'ranges' && pages ? validateRanges(o.ranges, pages) : null;
  return (
    <div className="flex flex-col gap-4">
      {pages ? <p className="text-xs text-fg-subtle">{interpolate(s.pageCount, { count: pages })}</p> : null}
      <Segmented
        label={s.splitMode}
        value={o.mode}
        onChange={(mode) => set({ mode })}
        options={[
          { value: 'ranges', label: s.modeRanges },
          { value: 'every', label: s.modeEvery },
          { value: 'everyN', label: s.modeEveryN },
        ]}
        data-testid="split-mode"
      />
      <Segmented
        label=""
        value={o.mode}
        onChange={(mode) => set({ mode })}
        options={[
          { value: 'selected', label: s.modeSelected },
          { value: 'size', label: s.modeSize },
        ]}
      />
      {o.mode === 'ranges' ? <Input label={s.ranges} value={o.ranges} onChange={(e) => set({ ranges: e.target.value })} help={s.rangesHelp} error={rangeError ?? undefined} data-testid="split-ranges" /> : null}
      {o.mode === 'everyN' ? <Input label={s.everyN} type="number" inputMode="numeric" min={1} value={o.n} onChange={(e) => set({ n: Math.max(1, Number(e.target.value) || 1) })} data-testid="split-n" /> : null}
      {o.mode === 'size' ? <Input label={s.maxSize} type="number" inputMode="numeric" min={1} value={o.maxKb} onChange={(e) => set({ maxKb: Math.max(1, Number(e.target.value) || 1) })} data-testid="split-size" /> : null}
      {o.mode === 'selected' && item && pages ? (
        <>
          <SelectGrid file={item.file} pageCount={pages} selected={o.selected[item.id] ?? []} onChange={(sel) => set({ selected: { ...o.selected, [item.id]: sel } })} s={s} />
          <Switch label={s.separateFiles} checked={o.separate} onChange={(v) => set({ separate: v })} />
        </>
      ) : null}
    </div>
  );
}

const module: ToolModule<SplitOptionsUi> = { engine: splitEngine, OptionsPanel: Panel };
export default module;
