import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Input, Segmented, Select, Slider, Switch } from '@/components/ui/Field';
import { disposePdfWorkers, getPdfWorker, pdfBlob, progressProxy } from '@/lib/pdf/engine';
import { mmToPt, PAGE_SIZES } from '@/lib/pdf/page-sizes';
import type { ImagePlacement, ImagesToPdfOptions } from '@/lib/pdf/types';
import { splitName } from '@/lib/filename';
import { throwIfAborted } from '@/lib/workers/create';
import { transfer } from 'comlink';
import { imageForPdf } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export interface ImageToPdfOptions {
  pageSize: ImagesToPdfOptions['pageSize'];
  orientation: ImagesToPdfOptions['orientation'];
  marginMm: number;
  fit: 'contain' | 'cover';
  perPage: number;
  compress: boolean;
  quality: number;
  dpi: number;
}

export const defaultImageToPdfOptions: ImageToPdfOptions = {
  pageSize: 'a4',
  orientation: 'auto',
  marginMm: 10,
  fit: 'contain',
  perPage: 1,
  compress: false,
  quality: 80,
  dpi: 96,
};

export const imageToPdfEngine: ToolEngine<ImageToPdfOptions> = {
  id: 'image-to-pdf',
  defaultOptions: defaultImageToPdfOptions,
  async process(item, options, ctx) {
    return this.processBatch!([item], options, ctx);
  },
  async processBatch(items: QueueItem[], options: ImageToPdfOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultImageToPdfOptions, ...options };
    const images: ImagePlacement[] = [];
    for (let i = 0; i < items.length; i++) {
      throwIfAborted(ctx.signal);
      images.push(await imageForPdf(items[i]!, { ...ctx, onProgress: () => {} }, o.compress, o.quality));
      ctx.onProgress(Math.round(((i + 1) / items.length) * 50));
    }
    const api = getPdfWorker();
    const bytes = await api.imagesToPdf(
      transfer(images, images.map((im) => im.bytes)),
      { pageSize: o.pageSize, orientation: o.orientation, margin: mmToPt(o.marginMm), fit: o.fit, perPage: o.perPage, dpi: o.dpi },
      progressProxy((p) => ctx.onProgress(50 + p / 2)),
    );
    throwIfAborted(ctx.signal);
    const { base } = splitName(items[0]!.name);
    return { blob: pdfBlob(bytes), name: items.length > 1 ? `${base}-and-${items.length - 1}-more.pdf` : `${base}.pdf`, note: `${items.length} image${items.length > 1 ? 's' : ''}` };
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, locale }: OptionsPanelProps<ImageToPdfOptions>) {
  const s = pdfStrings(locale);
  const o = { ...defaultImageToPdfOptions, ...options };
  const set = (patch: Partial<ImageToPdfOptions>) => onChange({ ...o, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <p className="text-xs text-fg-subtle">{s.imagesHint}</p>
      <Select
        label={s.pageSize}
        value={o.pageSize}
        options={[...Object.entries(PAGE_SIZES).map(([k, v]) => ({ value: k, label: v.label })), { value: 'fit', label: s.fitImage }]}
        onChange={(e) => set({ pageSize: e.target.value as ImageToPdfOptions['pageSize'] })}
        data-testid="page-size"
      />
      {o.pageSize !== 'fit' ? (
        <>
          <Segmented
            label={s.orientation}
            value={o.orientation}
            onChange={(orientation) => set({ orientation })}
            options={[
              { value: 'auto', label: s.auto },
              { value: 'portrait', label: s.portrait },
              { value: 'landscape', label: s.landscape },
            ]}
          />
          <Input label={s.margin} type="number" inputMode="decimal" min={0} max={50} value={o.marginMm} onChange={(e) => set({ marginMm: Math.max(0, Number(e.target.value) || 0) })} />
          <Segmented
            label={s.fit}
            value={o.fit}
            onChange={(fit) => set({ fit })}
            options={[
              { value: 'contain', label: s.fitContain },
              { value: 'cover', label: s.fitCover },
            ]}
          />
          <Select
            label={s.perPage}
            value={String(o.perPage)}
            options={[1, 2, 4, 6, 9].map((n) => ({ value: String(n), label: String(n) }))}
            onChange={(e) => set({ perPage: Number(e.target.value) })}
            data-testid="per-page"
          />
        </>
      ) : (
        <Input label={s.dpi} type="number" inputMode="numeric" min={36} max={1200} value={o.dpi} onChange={(e) => set({ dpi: Math.max(36, Number(e.target.value) || 96) })} />
      )}
      <Switch label={s.compressImages} help={s.compressHelp} checked={o.compress} onChange={(v) => set({ compress: v })} data-testid="compress-images" />
      {o.compress ? <Slider label={s.quality} value={o.quality} min={30} max={95} onChange={(v) => set({ quality: v })} /> : null}
    </div>
  );
}

const module: ToolModule<ImageToPdfOptions> = { engine: imageToPdfEngine, OptionsPanel: Panel };
export default module;
