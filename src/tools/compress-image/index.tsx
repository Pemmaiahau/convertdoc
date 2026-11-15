import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { disposeImageWorkers, processImage } from '@/lib/image/engine';
import type { ImageJob } from '@/lib/image/types';
import { Segmented } from '@/components/ui/Field';
import { buildOutputSpec, DEFAULT_OUTPUT_OPTIONS, kbToBytes, resolveFormat, type OutputOptions } from '../_shared/output';
import { OutputFields, TargetSizeFields } from '../_shared/OutputFields';
import { toolStrings } from '../_shared/strings';

export interface CompressOptions {
  mode: 'lossy' | 'lossless';
  output: OutputOptions;
  targetEnabled: boolean;
  targetMaxKb: number;
  targetMinKb: number;
}

export const defaultCompressOptions: CompressOptions = {
  mode: 'lossy',
  output: { ...DEFAULT_OUTPUT_OPTIONS, quality: 75, pngOptimise: 3 },
  targetEnabled: false,
  targetMaxKb: 200,
  targetMinKb: 0,
};

export const compressEngine: ToolEngine<CompressOptions> = {
  id: 'compress-image',
  defaultOptions: defaultCompressOptions,
  async process(item: QueueItem, options: CompressOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const opts = { ...defaultCompressOptions, ...options, output: { ...defaultCompressOptions.output, ...options.output } };
    const lossless = opts.mode === 'lossless';
    const format = resolveFormat(opts.output.format, item);
    // Lossless for a JPEG input means "re-encode losslessly" → PNG would balloon; keep JPEG at max quality instead.
    const output = buildOutputSpec({ ...opts.output, lossless }, item, {
      format,
      quality: lossless ? 100 : opts.output.quality,
      pngOptimise: Math.max(1, opts.output.pngOptimise),
    });
    const job: ImageJob = {
      autoOrient: true,
      rotate: 0,
      flipH: false,
      flipV: false,
      output,
      targetSize: opts.targetEnabled && opts.targetMaxKb > 0 ? { maxBytes: kbToBytes(opts.targetMaxKb), minBytes: opts.targetMinKb > 0 ? kbToBytes(opts.targetMinKb) : undefined } : undefined,
      frames: 'first',
      stripMetadata: opts.output.stripMetadata,
    };
    const result = await processImage(item, job, ctx);
    // Honest result: never hand back a bigger file than the input when formats match.
    if (result.blob.size >= item.size && output.format === resolveFormat('keep', item) && !job.targetSize) {
      return { ...result, blob: item.file, name: item.name, note: 'Already optimised – original kept' };
    }
    return result;
  },
  dispose: disposeImageWorkers,
};

function CompressOptionsPanel({ options, onChange, locale }: OptionsPanelProps<CompressOptions>) {
  const s = toolStrings(locale);
  const o = { ...defaultCompressOptions, ...options, output: { ...defaultCompressOptions.output, ...options.output } };
  const set = (patch: Partial<CompressOptions>) => onChange({ ...o, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.compressMode}
        value={o.mode}
        onChange={(mode) => set({ mode })}
        options={[
          { value: 'lossy', label: s.lossy },
          { value: 'lossless', label: s.losslessMode },
        ]}
      />
      {o.mode === 'lossy' ? (
        <TargetSizeFields enabled={o.targetEnabled} maxKb={o.targetMaxKb} minKb={o.targetMinKb} onChange={(t) => set({ targetEnabled: t.enabled, targetMaxKb: t.maxKb, targetMinKb: t.minKb })} s={s} />
      ) : null}
      <OutputFields
        value={o.mode === 'lossless' ? { ...o.output, lossless: true } : o.output}
        onChange={(output) => set({ output })}
        s={s}
        formats={['keep', 'jpeg', 'png', 'webp', 'avif']}
        showPngLevel
      />
    </div>
  );
}

const module: ToolModule<CompressOptions> = { engine: compressEngine, OptionsPanel: CompressOptionsPanel };
export default module;
