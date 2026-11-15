import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { disposeImageWorkers, processImage } from '@/lib/image/engine';
import type { ImageJob, OutputFormat } from '@/lib/image/types';
import { Segmented } from '@/components/ui/Field';
import { buildOutputSpec, DEFAULT_OUTPUT_OPTIONS, type OutputOptions } from '../_shared/output';
import { OutputFields } from '../_shared/OutputFields';
import { toolStrings } from '../_shared/strings';

export interface ConvertOptions {
  output: OutputOptions & { format: OutputFormat };
  frames: 'first' | 'all';
  icoSizes: number[];
}

export const defaultConvertOptions: ConvertOptions = {
  output: { ...DEFAULT_OUTPUT_OPTIONS, format: 'jpeg', quality: 85 },
  frames: 'first',
  icoSizes: [16, 32, 48, 64, 128, 256],
};

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];

export const convertEngine: ToolEngine<ConvertOptions> = {
  id: 'convert-image',
  defaultOptions: defaultConvertOptions,
  async process(item: QueueItem, options: ConvertOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const opts = { ...defaultConvertOptions, ...options, output: { ...defaultConvertOptions.output, ...options.output } };
    const output = buildOutputSpec(opts.output, item, { format: opts.output.format, icoSizes: opts.icoSizes });
    const job: ImageJob = {
      autoOrient: true,
      rotate: 0,
      flipH: false,
      flipV: false,
      output,
      frames: opts.frames,
      stripMetadata: opts.output.stripMetadata,
    };
    return processImage(item, job, ctx);
  },
  dispose: disposeImageWorkers,
};

function ConvertOptionsPanel({ options, onChange, locale }: OptionsPanelProps<ConvertOptions>) {
  const s = toolStrings(locale);
  const o = { ...defaultConvertOptions, ...options, output: { ...defaultConvertOptions.output, ...options.output } };
  const set = (patch: Partial<ConvertOptions>) => onChange({ ...o, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <OutputFields value={o.output} onChange={(output) => set({ output: output as ConvertOptions['output'] })} s={s} allowKeep={false} showPngLevel />
      {o.output.format === 'ico' ? (
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-medium">{s.icoSizes}</legend>
          <div className="flex flex-wrap gap-2">
            {ICO_SIZES.map((size) => {
              const on = o.icoSizes.includes(size);
              return (
                <label key={size} className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border-strong px-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary-soft">
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => set({ icoSizes: on ? o.icoSizes.filter((x) => x !== size) : [...o.icoSizes, size].sort((a, b) => a - b) })}
                    className="accent-[var(--color-primary)]"
                  />
                  {size}
                </label>
              );
            })}
          </div>
        </fieldset>
      ) : null}
      <Segmented
        label={s.frames}
        value={o.frames}
        onChange={(frames) => set({ frames })}
        options={[
          { value: 'first', label: s.framesFirst },
          { value: 'all', label: s.framesAll },
        ]}
      />
    </div>
  );
}

const module: ToolModule<ConvertOptions> = { engine: convertEngine, OptionsPanel: ConvertOptionsPanel };
export default module;
