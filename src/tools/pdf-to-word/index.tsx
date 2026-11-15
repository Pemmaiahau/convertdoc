import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Segmented, Select } from '@/components/ui/Field';
import { convertItem } from '../_shared/office-common';
import { officeStrings } from '../_shared/office-strings';

export interface PdfToWordOptions {
  mode: 'text' | 'image';
  dpi: number;
}

export const defaultPdfToWordOptions: PdfToWordOptions = { mode: 'text', dpi: 150 };

export const pdfToWordEngine: ToolEngine<PdfToWordOptions> = {
  id: 'pdf-to-word',
  defaultOptions: defaultPdfToWordOptions,
  async process(item: QueueItem, options: PdfToWordOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultPdfToWordOptions, ...options };
    return convertItem(item, ['pdf'], 'docx', { mode: o.mode, dpi: o.dpi }, ctx);
  },
};

function Panel({ options, onChange, locale }: OptionsPanelProps<PdfToWordOptions>) {
  const s = officeStrings(locale);
  const o = { ...defaultPdfToWordOptions, ...options };
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.wordMode}
        value={o.mode}
        onChange={(mode) => onChange({ ...o, mode })}
        options={[
          { value: 'text', label: s.wordText },
          { value: 'image', label: s.wordImage },
        ]}
        data-testid="word-mode"
      />
      <p className="text-xs text-fg-subtle">{o.mode === 'text' ? s.wordTextHelp : s.wordImageHelp}</p>
      {o.mode === 'image' ? (
        <Select label={s.wordDpi} value={String(o.dpi)} options={[96, 150, 200, 300].map((d) => ({ value: String(d), label: String(d) }))} onChange={(e) => onChange({ ...o, dpi: Number(e.target.value) })} />
      ) : null}
      <p className="text-xs text-fg-subtle">{s.honesty}</p>
    </div>
  );
}

const module: ToolModule<PdfToWordOptions> = { engine: pdfToWordEngine, OptionsPanel: Panel };
export default module;
