import { useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { transfer } from 'comlink';
import { Input, Segmented, Select, Slider } from '@/components/ui/Field';
import { disposePdfWorkers, getPdfWorker, pdfInfo } from '@/lib/pdf/engine';
import type { WatermarkPosition } from '@/lib/pdf/types';
import { sniffFile } from '@/lib/files/sniff';
import { throwIfAborted } from '@/lib/workers/create';
import { pagesFromRanges, pdfOutput } from '../_shared/pdf-common';
import { pdfStrings } from '../_shared/pdf-strings';

export interface WatermarkUiOptions {
  kind: 'text' | 'image';
  text: string;
  fontSize: number;
  color: string;
  opacity: number;
  rotation: number;
  position: WatermarkPosition;
  imageScale: number;
  pages: string;
}

export const defaultWatermarkOptions: WatermarkUiOptions = {
  kind: 'text',
  text: 'CONFIDENTIAL',
  fontSize: 48,
  color: '#9ca3af',
  opacity: 35,
  rotation: 0,
  position: 'diagonal',
  imageScale: 40,
  pages: '',
};

/** Watermark image bytes are kept in memory only (never in localStorage). */
let watermarkImage: { bytes: ArrayBuffer; kind: 'png' | 'jpeg'; name: string } | undefined;

export const watermarkPdfEngine: ToolEngine<WatermarkUiOptions> = {
  id: 'watermark-pdf',
  defaultOptions: defaultWatermarkOptions,
  async process(item: QueueItem, options: WatermarkUiOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultWatermarkOptions, ...options };
    if (o.kind === 'image' && !watermarkImage) throw new Error('Choose a PNG or JPG watermark image first.');
    if (o.kind === 'text' && !o.text.trim()) throw new Error('Enter the watermark text.');
    const info = await pdfInfo(item.file);
    const bytes = await item.file.arrayBuffer();
    ctx.onProgress(30);
    const out = await getPdfWorker().watermark(transfer(bytes, [bytes]), {
      kind: o.kind,
      text: o.text,
      fontSize: o.fontSize,
      color: o.color,
      opacity: Math.max(0.02, Math.min(1, o.opacity / 100)),
      rotation: o.rotation,
      position: o.position,
      image: o.kind === 'image' && watermarkImage ? { bytes: watermarkImage.bytes.slice(0), kind: watermarkImage.kind } : undefined,
      imageScale: o.imageScale / 100,
      pages: pagesFromRanges(o.pages, info.pages),
    });
    throwIfAborted(ctx.signal);
    ctx.onProgress(100);
    return pdfOutput(item, out);
  },
  dispose: disposePdfWorkers,
};

function Panel({ options, onChange, locale }: OptionsPanelProps<WatermarkUiOptions>) {
  const s = pdfStrings(locale);
  const o = { ...defaultWatermarkOptions, ...options };
  const set = (patch: Partial<WatermarkUiOptions>) => onChange({ ...o, ...patch });
  const [imageName, setImageName] = useState(watermarkImage?.name ?? '');
  const [imageError, setImageError] = useState<string>();
  const positions: { value: WatermarkPosition; label: string }[] = [
    { value: 'diagonal', label: s.posDiagonal },
    { value: 'center', label: s.posCenter },
    { value: 'tile', label: s.posTile },
    { value: 'top-left', label: s.posTopLeft },
    { value: 'top-right', label: s.posTopRight },
    { value: 'bottom-left', label: s.posBottomLeft },
    { value: 'bottom-right', label: s.posBottomRight },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.watermarkKind}
        value={o.kind}
        onChange={(kind) => set({ kind })}
        options={[
          { value: 'text', label: s.textWatermark },
          { value: 'image', label: s.imageWatermark },
        ]}
      />
      {o.kind === 'text' ? (
        <>
          <Input label={s.text} value={o.text} onChange={(e) => set({ text: e.target.value })} data-testid="watermark-text" />
          <Slider label={s.fontSize} value={o.fontSize} min={8} max={144} onChange={(v) => set({ fontSize: v })} />
          <Input label={s.color} type="color" value={o.color} onChange={(e) => set({ color: e.target.value })} className="h-11 w-full cursor-pointer p-1" />
        </>
      ) : (
        <Input
          label={s.imageFile}
          type="file"
          accept="image/png,image/jpeg,.png,.jpg,.jpeg"
          help={imageName || undefined}
          error={imageError}
          className="h-11 w-full py-2"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const type = await sniffFile(f);
            if (type !== 'image/png' && type !== 'image/jpeg') {
              setImageError('PNG or JPG only');
              return;
            }
            setImageError(undefined);
            watermarkImage = { bytes: await f.arrayBuffer(), kind: type === 'image/png' ? 'png' : 'jpeg', name: f.name };
            setImageName(f.name);
          }}
          data-testid="watermark-image"
        />
      )}
      {o.kind === 'image' ? <Slider label={s.imageScale} value={o.imageScale} min={5} max={100} onChange={(v) => set({ imageScale: v })} format={(v) => `${v}%`} /> : null}
      <Slider label={s.opacity} value={o.opacity} min={5} max={100} onChange={(v) => set({ opacity: v })} format={(v) => `${v}%`} />
      <Select label={s.position} value={o.position} options={positions} onChange={(e) => set({ position: e.target.value as WatermarkPosition })} data-testid="watermark-position" />
      {o.position !== 'diagonal' ? <Slider label={s.rotation} value={o.rotation} min={-90} max={90} onChange={(v) => set({ rotation: v })} format={(v) => `${v}°`} /> : null}
      <Input label={s.pagesLabel} value={o.pages} onChange={(e) => set({ pages: e.target.value })} help={s.pagesHelp} />
    </div>
  );
}

const module: ToolModule<WatermarkUiOptions> = { engine: watermarkPdfEngine, OptionsPanel: Panel };
export default module;
