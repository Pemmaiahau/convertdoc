import { transfer } from 'comlink';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { useQueue } from '@/lib/files/queue';
import { disposePdfWorkers, getPdfWorker } from '@/lib/pdf/engine';
import type { EditElement } from '@/lib/pdf/edit-types';
import { throwIfAborted } from '@/lib/workers/create';
import { pdfOutput } from '../_shared/pdf-common';
import { Editor } from './Editor';
import { buildRequest } from './export';
import { editorStrings } from './strings';

type Options = Record<string, never>;

/** Edits may hold personal data: kept in memory only, never persisted. */
const edits = new Map<string, EditElement[]>();

export const editPdfEngine: ToolEngine<Options> = {
  id: 'edit-pdf',
  defaultOptions: {},
  async process(item: QueueItem, _options: Options, ctx: ProcessContext): Promise<ProcessOutput> {
    const elements = edits.get(item.id) ?? [];
    if (!elements.length) throw new Error('Make at least one edit first.');
    const { request, asImage } = await buildRequest(elements);
    ctx.onProgress(30);
    const bytes = await item.file.arrayBuffer();
    // Font bytes are copied, not transferred: they are cached for the next run.
    const result = await getPdfWorker().editPdf(transfer(bytes, [bytes]), request);
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    const notes = [`${elements.length} edit${elements.length === 1 ? '' : 's'}`];
    if (result.covered) notes.push(`${result.covered} original text area(s) painted over, not deleted`);
    if (asImage) notes.push(`${asImage} text item(s) saved as images`);
    return pdfOutput(item, result.bytes, notes.join(' · '), '-edited');
  },
  dispose: disposePdfWorkers,
};

function Panel({ items, locale }: OptionsPanelProps<Options>) {
  const item = items[0];
  if (!item) return null;
  return (
    <Editor
      key={item.id}
      file={item.file}
      elements={edits.get(item.id) ?? []}
      s={editorStrings(locale)}
      onChange={(next) => {
        edits.set(item.id, next);
        // A further edit makes the last result stale: allow processing again.
        const { items: queue, retry } = useQueue.getState();
        const status = queue.find((i) => i.id === item.id)?.status;
        if (status === 'done' || status === 'error') retry(item.id);
      }}
    />
  );
}

const module: ToolModule<Options> = { engine: editPdfEngine, OptionsPanel: Panel, wide: true };
export default module;
