import { proxy, transfer } from 'comlink';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Input, Segmented, Select, Switch } from '@/components/ui/Field';
import { interpolate } from '@/i18n';
import { disposeImageWorkers, getImageWorker } from '@/lib/image/engine';
import type { Rect } from '@/lib/image/raw';
import { layoutSheet, PHOTO_STANDARDS, SHEET_SIZES } from '@/lib/image/sheet';
import { rasterizeSvg } from '@/lib/image/svg';
import { splitName } from '@/lib/filename';
import { mmToPt } from '@/lib/pdf/page-sizes';
import { throwIfAborted } from '@/lib/workers/create';
import { CropEditor } from '../crop-image/CropEditor';
import { toolStrings } from '../_shared/strings';
import { extrasStrings } from '../_shared/extras-strings';
import { useOptionsSetter } from '../_shared/useOptionsSetter';

export interface PassportOptions {
  standard: string;
  sheet: string;
  dpi: number;
  copies: number;
  gapMm: number;
  cutLines: boolean;
  format: 'jpeg' | 'png' | 'pdf';
  /** Crop per queue item id. */
  crops: Record<string, Rect>;
}

export const defaultPassportOptions: PassportOptions = { standard: '35x45', sheet: '4x6', dpi: 300, copies: 0, gapMm: 2, cutLines: true, format: 'jpeg', crops: {} };

function specFor(o: PassportOptions) {
  const photo = PHOTO_STANDARDS.find((p) => p.id === o.standard) ?? PHOTO_STANDARDS[0]!;
  const sheet = SHEET_SIZES.find((p) => p.id === o.sheet) ?? SHEET_SIZES[0]!;
  return { photo, sheet };
}

export const passportEngine: ToolEngine<PassportOptions> = {
  id: 'passport-photo',
  defaultOptions: defaultPassportOptions,
  async process(item: QueueItem, options: PassportOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultPassportOptions, ...options };
    const { photo, sheet } = specFor(o);
    const isSvg = /svg/.test(item.type) || /\.svg$/i.test(item.name);
    const source = isSvg
      ? { kind: 'raw' as const, image: await rasterizeSvg(item.file), type: 'image/svg+xml', name: item.name }
      : { kind: 'bytes' as const, bytes: await item.file.arrayBuffer(), type: item.type, name: item.name };
    const crop = o.crops?.[item.id] ?? (item.width && item.height ? centred(item.width, item.height, photo.widthMm / photo.heightMm) : undefined);
    const api = getImageWorker();
    const out = await api.passportSheet(
      transfer(source, [source.kind === 'bytes' ? source.bytes : (source.image.data.buffer as ArrayBuffer)]),
      { crop, photo, sheet, dpi: o.dpi, gapMm: o.gapMm, marginMm: 3, copies: o.copies, cutLines: o.cutLines, format: o.format === 'png' ? 'png' : 'jpeg', quality: 92 },
      proxy((p: number) => ctx.onProgress(o.format === 'pdf' ? p * 0.9 : p)),
    );
    throwIfAborted(ctx.signal);
    const { base } = splitName(item.name);
    if (o.format === 'pdf') {
      const { PDFDocument } = await import('pdf-lib');
      const doc = await PDFDocument.create();
      doc.setProducer('PixelFit');
      const img = await doc.embedJpg(out.bytes);
      const landscape = out.width > out.height;
      const w = mmToPt(landscape ? sheet.heightMm : sheet.widthMm);
      const h = mmToPt(landscape ? sheet.widthMm : sheet.heightMm);
      const page = doc.addPage([w, h]);
      page.drawImage(img, { x: 0, y: 0, width: w, height: h });
      ctx.onProgress(100);
      return { blob: new Blob([(await doc.save()) as unknown as BlobPart], { type: 'application/pdf' }), name: `${base}-passport-sheet.pdf`, note: out.note };
    }
    return { blob: new Blob([out.bytes], { type: out.mime }), name: `${base}-passport-sheet.${out.ext}`, width: out.width, height: out.height, note: out.note };
  },
  dispose: disposeImageWorkers,
};

function centred(w: number, h: number, ratio: number): Rect {
  let cw = w;
  let ch = Math.round(cw / ratio);
  if (ch > h) {
    ch = h;
    cw = Math.round(ch * ratio);
  }
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), width: cw, height: ch };
}

function Panel({ options, onChange, items, locale }: OptionsPanelProps<PassportOptions>) {
  const s = extrasStrings(locale);
  const ts = toolStrings(locale);
  const o = { ...defaultPassportOptions, ...options };
  const set = useOptionsSetter(o, onChange);
  const { photo, sheet } = specFor(o);
  const fits = layoutSheet(photo, sheet, o.dpi, o.gapMm, 3, 0).cells.length;
  const item = items[0];
  return (
    <div className="flex flex-col gap-4">
      <Select
        label={s.standard}
        value={o.standard}
        options={PHOTO_STANDARDS.map((p) => ({ value: p.id, label: p.label }))}
        onChange={(e) => {
          // A new aspect ratio invalidates the current crop.
          const crops = { ...o.crops };
          if (item) delete crops[item.id];
          set({ standard: e.target.value, crops });
        }}
        data-testid="passport-standard"
      />
      {item ? (
        <CropEditor
          key={`${item.id}-${o.standard}`}
          item={item}
          ratio="free"
          fixedRatio={photo.widthMm / photo.heightMm}
          crop={o.crops?.[item.id]}
          onRatio={() => {}}
          onCrop={(rect) => set({ crops: { ...o.crops, [item.id]: rect } })}
          s={ts}
        />
      ) : null}
      <p className="text-xs text-fg-subtle">{s.passportTip}</p>
      <Select label={s.sheet} value={o.sheet} options={SHEET_SIZES.map((p) => ({ value: p.id, label: p.label }))} onChange={(e) => set({ sheet: e.target.value })} data-testid="passport-sheet" />
      <p className="text-sm font-medium" data-testid="passport-fits">
        {interpolate(s.fits, { count: o.copies ? Math.min(o.copies, fits) : fits })}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Select label={s.dpi} value={String(o.dpi)} options={[300, 600].map((d) => ({ value: String(d), label: String(d) }))} onChange={(e) => set({ dpi: Number(e.target.value) })} />
        <Select
          label={s.copies}
          value={String(o.copies)}
          options={[{ value: '0', label: s.copiesAuto }, ...Array.from({ length: Math.max(1, fits) }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))]}
          onChange={(e) => set({ copies: Number(e.target.value) })}
        />
      </div>
      <Input label={s.gap} type="number" inputMode="decimal" min={0} max={20} step={0.5} value={o.gapMm} onChange={(e) => set({ gapMm: Math.max(0, Number(e.target.value) || 0) })} />
      <Switch label={s.cutLines} checked={o.cutLines} onChange={(v) => set({ cutLines: v })} />
      <Segmented
        label={s.outputFormat}
        value={o.format}
        onChange={(format) => set({ format })}
        options={[
          { value: 'jpeg', label: s.sheetJpg },
          { value: 'png', label: s.sheetPng },
          { value: 'pdf', label: s.sheetPdf },
        ]}
        data-testid="passport-format"
      />
      <p className="text-xs text-fg-subtle">{s.printTip}</p>
    </div>
  );
}

const module: ToolModule<PassportOptions> = { engine: passportEngine, OptionsPanel: Panel };
export default module;
