import { useEffect, useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { Input, Switch } from '@/components/ui/Field';
import { disposePdfWorkers, getPdfWorker, pdfInfo } from '@/lib/pdf/engine';
import type { PdfMetadata } from '@/lib/pdf/types';
import { throwIfAborted } from '@/lib/workers/create';
import { pdfOutput } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export interface MetadataUiOptions {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  creationDate: string;
  flatten: boolean;
}

export const defaultMetadataOptions: MetadataUiOptions = { title: '', author: '', subject: '', keywords: '', creator: '', producer: '', creationDate: '', flatten: false };

export const metadataEngine: ToolEngine<MetadataUiOptions> = {
  id: 'edit-pdf-metadata',
  defaultOptions: defaultMetadataOptions,
  async process(item: QueueItem, options: MetadataUiOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultMetadataOptions, ...options };
    const meta: PdfMetadata = {};
    for (const k of ['title', 'author', 'subject', 'keywords', 'creator', 'producer', 'creationDate'] as const) {
      if (o[k].trim()) meta[k] = o[k].trim();
    }
    const bytes = await item.file.arrayBuffer();
    ctx.onProgress(30);
    const out = await getPdfWorker().setMetadata(transfer(bytes, [bytes]), meta, o.flatten);
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    return pdfOutput(item, out, o.flatten ? 'Form flattened' : undefined);
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, items, locale }: OptionsPanelProps<MetadataUiOptions>) {
  const s = pdfStrings(locale);
  const o = { ...defaultMetadataOptions, ...options };
  const set = (patch: Partial<MetadataUiOptions>) => onChange({ ...o, ...patch });
  const item = items[0];
  const [current, setCurrent] = useState<PdfMetadata>({});
  const [hasForm, setHasForm] = useState(false);
  useEffect(() => {
    if (!item) return;
    pdfInfo(item.file)
      .then((i) => {
        setCurrent(i.metadata);
        setHasForm(i.hasForm);
      })
      .catch(() => setCurrent({}));
  }, [item]);
  const field = (k: keyof PdfMetadata & keyof MetadataUiOptions, label: string, type = 'text') => (
    <Input key={k} label={label} type={type} value={o[k] as string} placeholder={current[k] ?? ''} onChange={(e) => set({ [k]: e.target.value } as Partial<MetadataUiOptions>)} data-testid={`meta-${k}`} />
  );
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-fg-subtle">{s.metaCurrent}</p>
      {field('title', s.title)}
      {field('author', s.author)}
      {field('subject', s.subject)}
      {field('keywords', s.keywords)}
      {field('creator', s.creator)}
      {field('producer', s.producer)}
      {field('creationDate', s.creationDate, 'date')}
      <Switch label={s.flatten} help={`${s.flattenHelp}${hasForm ? '' : ' (no form fields found)'}`} checked={o.flatten} onChange={(v) => set({ flatten: v })} data-testid="flatten" />
    </div>
  );
}

const module: ToolModule<MetadataUiOptions> = { engine: metadataEngine, OptionsPanel: Panel };
export default module;
