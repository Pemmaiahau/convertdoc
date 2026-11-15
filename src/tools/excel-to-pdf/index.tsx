import { useEffect, useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Switch } from '@/components/ui/Field';
import { convertItem } from '../_shared/office-common';
import { officeStrings } from '../_shared/office-strings';
import { PathFields } from '../_shared/OfficeFields';

export interface ExcelToPdfOptions {
  path: 'vector' | 'direct';
  scale: number;
  quality: number;
  landscape: boolean;
  fitToWidth: boolean;
  gridlines: boolean;
  /** Excluded sheet names (per file name). */
  excluded: Record<string, string[]>;
}

export const defaultExcelOptions: ExcelToPdfOptions = { path: 'vector', scale: 2, quality: 85, landscape: false, fitToWidth: true, gridlines: true, excluded: {} };

export const excelToPdfEngine: ToolEngine<ExcelToPdfOptions> = {
  id: 'excel-to-pdf',
  defaultOptions: defaultExcelOptions,
  async process(item: QueueItem, options: ExcelToPdfOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultExcelOptions, ...options };
    const excluded = o.excluded?.[item.name] ?? [];
    let sheets: string[] = [];
    if (excluded.length) {
      const { readWorkbook } = await import('@/lib/office/xlsx');
      const { wb } = await readWorkbook(item.file);
      sheets = wb.SheetNames.filter((n) => !excluded.includes(n));
    }
    return convertItem(item, ['xlsx', 'csv'], o.path === 'vector' ? 'html' : 'pdf', { path: o.path, scale: o.scale, quality: o.quality, sheet: { landscape: o.landscape, fitToWidth: o.fitToWidth, gridlines: o.gridlines, sheets } }, ctx);
  },
};

function Panel({ options, onChange, items, locale }: OptionsPanelProps<ExcelToPdfOptions>) {
  const s = officeStrings(locale);
  const o = { ...defaultExcelOptions, ...options };
  const set = (patch: Partial<ExcelToPdfOptions>) => onChange({ ...o, ...patch });
  const item = items[0];
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    if (!item || /\.csv$/i.test(item.name)) {
      setNames([]);
      return;
    }
    import('@/lib/office/xlsx')
      .then(({ readWorkbook }) => readWorkbook(item.file))
      .then(({ wb }) => setNames(wb.SheetNames))
      .catch(() => setNames([]));
  }, [item]);
  const excluded = item ? (o.excluded?.[item.name] ?? []) : [];
  return (
    <div className="flex flex-col gap-4">
      <PathFields path={o.path} scale={o.scale} quality={o.quality} onChange={(n) => set(n)} s={s} />
      <Switch label={s.landscape} checked={o.landscape} onChange={(v) => set({ landscape: v })} data-testid="landscape" />
      <Switch label={s.fitWidth} checked={o.fitToWidth} onChange={(v) => set({ fitToWidth: v })} />
      <Switch label={s.gridlines} checked={o.gridlines} onChange={(v) => set({ gridlines: v })} />
      {item && names.length > 1 ? (
        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm font-medium">{s.sheets}</legend>
          {names.map((n) => (
            <label key={n} className="flex h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-[var(--color-primary)]"
                checked={!excluded.includes(n)}
                onChange={(e) => set({ excluded: { ...(o.excluded ?? {}), [item.name]: e.target.checked ? excluded.filter((x) => x !== n) : [...excluded, n] } })}
              />
              {n}
            </label>
          ))}
        </fieldset>
      ) : null}
    </div>
  );
}

const module: ToolModule<ExcelToPdfOptions> = { engine: excelToPdfEngine, OptionsPanel: Panel };
export default module;
