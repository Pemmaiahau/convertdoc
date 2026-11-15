import { useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Segmented } from '@/components/ui/Field';
import { Button } from '@/components/ui/Button';
import { disposeOcr } from '@/lib/office/ocr';
import type { OcrLang } from '@/lib/office/ocr';
import { convertItem } from '../_shared/office-common';
import { officeStrings } from '../_shared/office-strings';

export interface OcrOptions {
  languages: OcrLang[];
  output: 'txt' | 'docx';
}

export const defaultOcrOptions: OcrOptions = { languages: ['eng'], output: 'txt' };

export const ocrEngine: ToolEngine<OcrOptions> = {
  id: 'ocr',
  defaultOptions: defaultOcrOptions,
  async process(item: QueueItem, options: OcrOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultOcrOptions, ...options };
    const isPdf = item.type === 'application/pdf' || /\.pdf$/i.test(item.name);
    const out = await convertItem(item, isPdf ? ['pdf'] : ['image'], isPdf ? 'txt' : o.output === 'docx' ? 'docx' : 'txt', { languages: o.languages.length ? o.languages : ['eng'], ocrOutput: o.output }, ctx);
    if (isPdf && o.output === 'docx' && out.text != null) {
      const { textToDocx } = await import('@/lib/office/ocr');
      return { ...out, blob: await textToDocx(out.text, item.name), name: out.name.replace(/\.txt$/, '.docx') };
    }
    return out;
  },
  dispose: () => {
    void disposeOcr();
  },
};

function Panel({ options, onChange, items, locale }: OptionsPanelProps<OcrOptions>) {
  const s = officeStrings(locale);
  const o = { ...defaultOcrOptions, ...options };
  const [copied, setCopied] = useState<string | null>(null);
  const toggle = (lang: OcrLang) => {
    const next = o.languages.includes(lang) ? o.languages.filter((l) => l !== lang) : [...o.languages, lang];
    onChange({ ...o, languages: next.length ? next : ['eng'] });
  };
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">{s.ocrLanguages}</legend>
        {(['eng', 'hin'] as OcrLang[]).map((lang) => (
          <label key={lang} className="flex h-11 items-center gap-2 text-sm">
            <input type="checkbox" className="accent-[var(--color-primary)]" checked={o.languages.includes(lang)} onChange={() => toggle(lang)} data-testid={`ocr-lang-${lang}`} />
            {lang === 'eng' ? s.ocrEnglish : s.ocrHindi}
          </label>
        ))}
      </fieldset>
      <Segmented
        label={s.ocrOutput}
        value={o.output}
        onChange={(output) => onChange({ ...o, output })}
        options={[
          { value: 'txt', label: s.ocrTxt },
          { value: 'docx', label: s.ocrDocx },
        ]}
      />
      <p className="text-xs text-fg-subtle">{s.ocrNote}</p>
      <p className="text-xs text-fg-subtle">{s.ocrPdfPages}</p>
      {items
        .filter((it) => it.output?.text != null)
        .map((it) => (
          <section key={it.id} className="rounded-xl border border-border p-3" data-testid="ocr-result">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="truncate text-sm font-medium">{it.name}</h3>
              <Button
                size="sm"
                variant="outline"
                icon="clipboard"
                onClick={async () => {
                  await navigator.clipboard.writeText(it.output!.text ?? '');
                  setCopied(it.id);
                  setTimeout(() => setCopied(null), 1500);
                }}
              >
                {copied === it.id ? s.ocrCopied : s.ocrCopy}
              </Button>
            </div>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-xs" data-testid="ocr-text">
              {it.output!.text || s.noText}
            </pre>
          </section>
        ))}
    </div>
  );
}

const module: ToolModule<OcrOptions> = { engine: ocrEngine, OptionsPanel: Panel };
export default module;
