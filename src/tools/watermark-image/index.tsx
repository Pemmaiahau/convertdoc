import { useState } from 'react';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Input, Segmented, Select, Slider } from '@/components/ui/Field';
import { disposeImageWorkers, processImage } from '@/lib/image/engine';
import { applyWatermark, NO_OFFSCREEN_CANVAS, type ImageWatermark, type WatermarkPosition } from '@/lib/image/overlay';
import type { ImageJob } from '@/lib/image/types';
import { sniffFile } from '@/lib/files/sniff';
import { splitName } from '@/lib/filename';
import { buildOutputSpec, DEFAULT_OUTPUT_OPTIONS, type OutputOptions } from '../_shared/output';
import { OutputFields } from '../_shared/OutputFields';
import { toolStrings } from '../_shared/strings';
import { extrasStrings } from '../_shared/extras-strings';

export interface WatermarkImageOptions {
  kind: 'text' | 'image';
  text: string;
  fontSizePct: number;
  color: string;
  opacity: number;
  rotation: number;
  position: WatermarkPosition;
  imageWidthPct: number;
  marginPct: number;
  output: OutputOptions;
}

export const defaultWatermarkImageOptions: WatermarkImageOptions = {
  kind: 'text',
  text: '© PixelFit',
  fontSizePct: 6,
  color: '#ffffff',
  opacity: 60,
  rotation: 0,
  position: 'bottom-right',
  imageWidthPct: 20,
  marginPct: 3,
  output: { ...DEFAULT_OUTPUT_OPTIONS, quality: 88 },
};

/**
 * Fallback for browsers whose workers lack OffscreenCanvas: decode upright to
 * lossless PNG in the worker, draw the watermark on a page canvas, then encode
 * the final format in the worker again.
 */
async function watermarkOnMainThread(item: QueueItem, job: ImageJob, ctx: ProcessContext): Promise<ProcessOutput> {
  const lossless = await processImage(
    item,
    { ...job, watermark: undefined, output: { ...job.output, format: 'png', pngOptimise: 0, lossless: true, keepExif: false }, targetSize: undefined },
    { ...ctx, onProgress: (p) => ctx.onProgress(p * 0.4) },
  );
  const bitmap = await createImageBitmap(lossless.blob);
  const c = document.createElement('canvas');
  c.width = bitmap.width;
  c.height = bitmap.height;
  const c2d = c.getContext('2d', { willReadFrequently: true })!;
  c2d.drawImage(bitmap, 0, 0);
  bitmap.close();
  const raw = c2d.getImageData(0, 0, c.width, c.height);
  const marked = await applyWatermark({ data: raw.data, width: c.width, height: c.height }, job.watermark!);
  c2d.putImageData(new ImageData(marked.data as Uint8ClampedArray<ArrayBuffer>, marked.width, marked.height), 0, 0);
  const png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/png'));
  c.width = c.height = 0;
  const file = new File([png], `${splitName(item.name).base}.png`, { type: 'image/png' });
  const out = await processImage(
    { ...item, file, type: 'image/png', size: png.size },
    { ...job, watermark: undefined, autoOrient: false },
    { ...ctx, onProgress: (p) => ctx.onProgress(40 + p * 0.6) },
  );
  return out;
}

/** The logo lives in memory only (never in localStorage). */
let logo: { bytes: ArrayBuffer; name: string } | undefined;

export function toWatermark(o: WatermarkImageOptions): ImageWatermark {
  return {
    kind: o.kind,
    text: o.text,
    fontSizePct: o.fontSizePct,
    color: o.color,
    opacity: o.opacity / 100,
    rotation: o.rotation,
    position: o.position,
    image: o.kind === 'image' ? logo?.bytes.slice(0) : undefined,
    imageWidthPct: o.imageWidthPct,
    marginPct: o.marginPct,
  };
}

export const watermarkImageEngine: ToolEngine<WatermarkImageOptions> = {
  id: 'watermark-image',
  defaultOptions: defaultWatermarkImageOptions,
  async process(item: QueueItem, options: WatermarkImageOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultWatermarkImageOptions, ...options, output: { ...defaultWatermarkImageOptions.output, ...options.output } };
    if (o.kind === 'image' && !logo) throw new Error('Choose a PNG or JPG watermark image first.');
    if (o.kind === 'text' && !o.text.trim()) throw new Error('Enter the watermark text.');
    const job: ImageJob = {
      autoOrient: true,
      rotate: 0,
      flipH: false,
      flipV: false,
      watermark: toWatermark(o),
      output: buildOutputSpec(o.output, item),
      frames: 'first',
      stripMetadata: o.output.stripMetadata,
    };
    try {
      return await processImage(item, job, ctx);
    } catch (err) {
      if (!(err instanceof Error) || !err.message.includes(NO_OFFSCREEN_CANVAS)) throw err;
      return watermarkOnMainThread(item, job, ctx);
    }
  },
  dispose: disposeImageWorkers,
};

export function WatermarkFields({ value, onChange, locale }: { value: WatermarkImageOptions; onChange: (v: WatermarkImageOptions) => void; locale: OptionsPanelProps<unknown>['locale'] }) {
  const s = extrasStrings(locale);
  const o = value;
  const set = (patch: Partial<WatermarkImageOptions>) => onChange({ ...o, ...patch });
  const [logoName, setLogoName] = useState(logo?.name ?? '');
  const [logoError, setLogoError] = useState<string>();
  const positions: { value: WatermarkPosition; label: string }[] = [
    { value: 'bottom-right', label: s.posBottomRight },
    { value: 'bottom-left', label: s.posBottomLeft },
    { value: 'top-right', label: s.posTopRight },
    { value: 'top-left', label: s.posTopLeft },
    { value: 'center', label: s.posCenter },
    { value: 'diagonal', label: s.posDiagonal },
    { value: 'tile', label: s.posTile },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.watermarkKind}
        value={o.kind}
        onChange={(kind) => set({ kind })}
        options={[
          { value: 'text', label: s.text },
          { value: 'image', label: s.image },
        ]}
      />
      {o.kind === 'text' ? (
        <>
          <Input label={s.watermarkText} value={o.text} onChange={(e) => set({ text: e.target.value })} data-testid="wm-text" />
          <Slider label={s.fontSize} value={o.fontSizePct} min={1} max={30} onChange={(v) => set({ fontSizePct: v })} format={(v) => `${v}%`} />
          <Input label={s.color} type="color" value={o.color} onChange={(e) => set({ color: e.target.value })} className="h-11 w-full cursor-pointer p-1" />
        </>
      ) : (
        <>
          <Input
            label={s.logo}
            type="file"
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            className="h-11 w-full py-2"
            help={logoName || s.chooseLogo}
            error={logoError}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const type = await sniffFile(f);
              if (type !== 'image/png' && type !== 'image/jpeg') {
                setLogoError('PNG or JPG only');
                return;
              }
              setLogoError(undefined);
              logo = { bytes: await f.arrayBuffer(), name: f.name };
              setLogoName(f.name);
            }}
            data-testid="wm-logo"
          />
          <Slider label={s.logoWidth} value={o.imageWidthPct} min={3} max={100} onChange={(v) => set({ imageWidthPct: v })} format={(v) => `${v}%`} />
        </>
      )}
      <Slider label={s.opacity} value={o.opacity} min={5} max={100} onChange={(v) => set({ opacity: v })} format={(v) => `${v}%`} />
      <Select label={s.position} value={o.position} options={positions} onChange={(e) => set({ position: e.target.value as WatermarkPosition })} data-testid="wm-position" />
      {o.position !== 'diagonal' ? <Slider label={s.rotation} value={o.rotation} min={-90} max={90} onChange={(v) => set({ rotation: v })} format={(v) => `${v}°`} /> : null}
      {['top-left', 'top-right', 'bottom-left', 'bottom-right'].includes(o.position) ? (
        <Slider label={s.margin} value={o.marginPct} min={0} max={20} onChange={(v) => set({ marginPct: v })} format={(v) => `${v}%`} />
      ) : null}
    </div>
  );
}

function Panel({ options, onChange, locale }: OptionsPanelProps<WatermarkImageOptions>) {
  const ts = toolStrings(locale);
  const o = { ...defaultWatermarkImageOptions, ...options, output: { ...defaultWatermarkImageOptions.output, ...options.output } };
  return (
    <div className="flex flex-col gap-4">
      <WatermarkFields value={o} onChange={onChange} locale={locale} />
      <OutputFields value={o.output} onChange={(output) => onChange({ ...o, output })} s={ts} formats={['keep', 'jpeg', 'png', 'webp', 'avif']} />
    </div>
  );
}

const module: ToolModule<WatermarkImageOptions> = { engine: watermarkImageEngine, OptionsPanel: Panel };
export default module;
