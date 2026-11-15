import { useEffect, useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { OrganiseGrid } from '@/components/pdf/PageGrid';
import { disposePdfWorkers, getPdfWorker, pdfInfo } from '@/lib/pdf/engine';
import type { OrganisePage } from '@/lib/pdf/types';
import { throwIfAborted } from '@/lib/workers/create';
import { pdfOutput } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export interface OrganiseOptions {
  /** Per queue item id. */
  pages: Record<string, OrganisePage[]>;
}

export const organiseEngine: ToolEngine<OrganiseOptions> = {
  id: 'organize-pdf',
  defaultOptions: { pages: {} },
  async process(item: QueueItem, options: OrganiseOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const info = await pdfInfo(item.file);
    const pages = options.pages?.[item.id] ?? Array.from({ length: info.pages }, (_, i) => ({ src: i, rotate: 0 }));
    if (!pages.length) throw new Error('No pages left in the document.');
    const bytes = await item.file.arrayBuffer();
    ctx.onProgress(20);
    const out = await getPdfWorker().organise(transfer(bytes, [bytes]), pages);
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    return pdfOutput(item, out, `${pages.length} pages`);
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, items, locale }: OptionsPanelProps<OrganiseOptions>) {
  const s = pdfStrings(locale);
  const item = items[0];
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!item) return;
    pdfInfo(item.file)
      .then((i) => setCount(i.pages))
      .catch(() => setCount(0));
  }, [item]);
  if (!item || !count) return <p className="text-xs text-fg-subtle">{s.loadingPages}</p>;
  const value = options.pages?.[item.id] ?? Array.from({ length: count }, (_, i) => ({ src: i, rotate: 0 }));
  return <OrganiseGrid file={item.file} pageCount={count} value={value} onChange={(pages) => onChange({ pages: { ...(options.pages ?? {}), [item.id]: pages } })} s={s} />;
}

const module: ToolModule<OrganiseOptions> = { engine: organiseEngine, OptionsPanel: Panel };
export default module;
