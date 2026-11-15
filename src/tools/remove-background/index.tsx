import { proxy, transfer } from 'comlink';
import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Input, Segmented, Slider } from '@/components/ui/Field';
import { WorkerPool, throwIfAborted } from '@/lib/workers/create';
import type { BgOptions, BgWorkerApi } from '@/lib/image/bg.worker';
import { processImage } from '@/lib/image/engine';
import { sniffFile } from '@/lib/files/sniff';
import { splitName } from '@/lib/filename';
import { extrasStrings } from '../_shared/extras-strings';

export interface RemoveBgOptions {
  model: BgOptions['model'];
  mode: 'transparent' | 'color';
  color: string;
  format: 'png' | 'webp' | 'jpeg';
  quality: number;
}

export const defaultRemoveBgOptions: RemoveBgOptions = { model: 'isnet_quint8', mode: 'transparent', color: '#ffffff', format: 'png', quality: 90 };

let pool: WorkerPool<BgWorkerApi> | undefined;
const worker = () => {
  // One worker: the model is large, keep a single copy in memory.
  pool ??= new WorkerPool<BgWorkerApi>(() => new Worker(new URL('../../lib/image/bg.worker.ts', import.meta.url), { type: 'module' }), 1);
  return pool.get();
};

/** Formats the model's decoder understands; others are converted to PNG first. */
const NATIVE = new Set(['image/png', 'image/jpeg', 'image/webp']);

export const removeBgEngine: ToolEngine<RemoveBgOptions> = {
  id: 'remove-background',
  defaultOptions: defaultRemoveBgOptions,
  async process(item: QueueItem, options: RemoveBgOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultRemoveBgOptions, ...options };
    const type = await sniffFile(item.file);
    let bytes: ArrayBuffer;
    let mime: string = type;
    if (NATIVE.has(type)) bytes = await item.file.arrayBuffer();
    else {
      // HEIC, AVIF, TIFF, BMP, GIF, SVG → upright PNG via the image worker.
      const png = await processImage(
        item,
        { autoOrient: true, rotate: 0, flipH: false, flipV: false, output: { format: 'png', quality: 100, lossless: true, background: '#ffffff', keepExif: false, pngOptimise: 0, icoSizes: [] }, frames: 'first', stripMetadata: true },
        { ...ctx, onProgress: () => {} },
      );
      bytes = await png.blob.arrayBuffer();
      mime = 'image/png';
    }
    throwIfAborted(ctx.signal);
    const format = o.mode === 'transparent' && o.format === 'jpeg' ? 'png' : o.format;
    const out = await worker().remove(
      transfer(bytes, [bytes]),
      mime,
      { model: o.model, background: o.mode === 'color' ? o.color : null, format, quality: o.quality },
      proxy((stage: 'download' | 'compute', p: number) => ctx.onProgress(stage === 'download' ? p * 60 : 60 + p * 39)),
    );
    throwIfAborted(ctx.signal);
    const ext = out.mime === 'image/jpeg' ? 'jpg' : out.mime === 'image/webp' ? 'webp' : 'png';
    const { base } = splitName(item.name);
    ctx.onProgress(100);
    return { blob: new Blob([out.bytes], { type: out.mime }), name: `${base}-no-bg.${ext}`, width: out.width, height: out.height, note: o.mode === 'transparent' ? 'Transparent background' : `Background ${o.color}` };
  },
  dispose() {
    pool?.dispose();
    pool = undefined;
  },
};

function Panel({ options, onChange, locale }: OptionsPanelProps<RemoveBgOptions>) {
  const s = extrasStrings(locale);
  const o = { ...defaultRemoveBgOptions, ...options };
  const set = (patch: Partial<RemoveBgOptions>) => onChange({ ...o, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.bgModel}
        value={o.model}
        onChange={(model) => set({ model })}
        options={[
          { value: 'isnet_quint8', label: s.bgFast },
          { value: 'isnet_fp16', label: s.bgBest },
        ]}
      />
      <Segmented
        label={s.bgBackground}
        value={o.mode}
        onChange={(mode) => set({ mode, format: mode === 'transparent' && o.format === 'jpeg' ? 'png' : o.format })}
        options={[
          { value: 'transparent', label: s.bgTransparent },
          { value: 'color', label: s.bgColor },
        ]}
        data-testid="bg-mode"
      />
      {o.mode === 'color' ? <Input label={s.bgColorPick} type="color" value={o.color} onChange={(e) => set({ color: e.target.value })} className="h-11 w-full cursor-pointer p-1" /> : null}
      <Segmented
        label={s.bgFormat}
        value={o.format}
        onChange={(format) => set({ format })}
        options={[
          { value: 'png', label: 'PNG' },
          { value: 'webp', label: 'WebP' },
          ...(o.mode === 'color' ? [{ value: 'jpeg' as const, label: 'JPG' }] : []),
        ]}
      />
      {o.format !== 'png' ? <Slider label="Quality" value={o.quality} min={40} max={100} onChange={(v) => set({ quality: v })} /> : null}
      <p className="text-xs text-fg-subtle">{s.bgNote}</p>
    </div>
  );
}

const module: ToolModule<RemoveBgOptions> = { engine: removeBgEngine, OptionsPanel: Panel };
export default module;
