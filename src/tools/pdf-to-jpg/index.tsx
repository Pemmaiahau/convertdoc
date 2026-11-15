import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { Input, Segmented, Select, Slider } from '@/components/ui/Field';
import { disposePdfWorkers, getPdfWorker, pdfInfo, progressProxy } from '@/lib/pdf/engine';
import { canvasToBlob, openPdf, renderPage } from '@/lib/pdf/pdfjs';
import { splitName } from '@/lib/filename';
import { throwIfAborted } from '@/lib/workers/create';
import { pagesFromRanges } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export interface PdfToImageOptions {
  mode: 'render' | 'extract';
  format: 'jpeg' | 'png';
  dpi: number;
  pages: string;
  quality: number;
}

export const defaultPdfToImageOptions: PdfToImageOptions = { mode: 'render', format: 'jpeg', dpi: 150, pages: '', quality: 90 };

export const pdfToImageEngine: ToolEngine<PdfToImageOptions> = {
  id: 'pdf-to-jpg',
  defaultOptions: defaultPdfToImageOptions,
  async process(item: QueueItem, options: PdfToImageOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultPdfToImageOptions, ...options };
    const { base } = splitName(item.name);
    if (o.mode === 'extract') {
      const bytes = await item.file.arrayBuffer();
      const images = await getPdfWorker().extractImages(transfer(bytes, [bytes]), progressProxy(ctx.onProgress));
      throwIfAborted(ctx.signal);
      if (!images.length) throw new Error('No embedded images were found in this PDF.');
      const files = images.map((im, i) => ({ blob: new Blob([im.bytes], { type: im.mime }), name: `${base}-image-${i + 1}.${im.ext}`, width: im.width, height: im.height }));
      const [first, ...rest] = files;
      return { blob: first!.blob, name: first!.name, width: first!.width, height: first!.height, extras: rest, note: `${files.length} image${files.length > 1 ? 's' : ''}` };
    }
    const info = await pdfInfo(item.file);
    const pages = pagesFromRanges(o.pages, info.pages);
    const list = pages.length ? pages : Array.from({ length: info.pages }, (_, i) => i + 1);
    const doc = await openPdf(item.file);
    const scale = Math.max(18, Math.min(600, o.dpi)) / 72;
    const type = o.format === 'png' ? 'image/png' : 'image/jpeg';
    const ext = o.format === 'png' ? 'png' : 'jpg';
    const files: { blob: Blob; name: string; width: number; height: number }[] = [];
    for (let i = 0; i < list.length; i++) {
      throwIfAborted(ctx.signal);
      const n = list[i]!;
      const r = await renderPage(doc, n, scale);
      const blob = await canvasToBlob(r.canvas, type, o.quality / 100);
      r.canvas.width = r.canvas.height = 0;
      files.push({ blob, name: `${base}-page-${n}.${ext}`, width: r.width, height: r.height });
      ctx.onProgress(Math.round(((i + 1) / list.length) * 100));
      await new Promise((res) => setTimeout(res, 0));
    }
    const [first, ...rest] = files;
    return { blob: first!.blob, name: first!.name, width: first!.width, height: first!.height, extras: rest, note: `${files.length} page${files.length > 1 ? 's' : ''} @ ${o.dpi} DPI` };
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, locale }: OptionsPanelProps<PdfToImageOptions>) {
  const s = pdfStrings(locale);
  const o = { ...defaultPdfToImageOptions, ...options };
  const set = (patch: Partial<PdfToImageOptions>) => onChange({ ...o, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.renderMode}
        value={o.mode}
        onChange={(mode) => set({ mode })}
        options={[
          { value: 'render', label: s.renderPages },
          { value: 'extract', label: s.extractImages },
        ]}
        data-testid="pdf-image-mode"
      />
      {o.mode === 'render' ? (
        <>
          <Select
            label={s.outputFormat}
            value={o.format}
            options={[
              { value: 'jpeg', label: 'JPG' },
              { value: 'png', label: 'PNG' },
            ]}
            onChange={(e) => set({ format: e.target.value as 'jpeg' | 'png' })}
            data-testid="output-format"
          />
          <Select
            label={s.dpi}
            value={String(o.dpi)}
            options={[72, 96, 150, 200, 300, 600].map((d) => ({ value: String(d), label: String(d) }))}
            onChange={(e) => set({ dpi: Number(e.target.value) })}
            data-testid="dpi"
          />
          {o.format === 'jpeg' ? <Slider label={s.quality} value={o.quality} min={30} max={100} onChange={(v) => set({ quality: v })} /> : null}
          <Input label={s.pagesLabel} value={o.pages} onChange={(e) => set({ pages: e.target.value })} help={s.pagesHelp} data-testid="pages" />
        </>
      ) : null}
    </div>
  );
}

const module: ToolModule<PdfToImageOptions> = { engine: pdfToImageEngine, OptionsPanel: Panel };
export default module;
