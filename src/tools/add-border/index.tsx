import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { Input, Segmented, Slider } from '@/components/ui/Field';
import { disposeImageWorkers, processImage } from '@/lib/image/engine';
import type { ImageJob } from '@/lib/image/types';
import { buildOutputSpec, DEFAULT_OUTPUT_OPTIONS, type OutputOptions } from '../_shared/output';
import { OutputFields } from '../_shared/OutputFields';
import { toolStrings } from '../_shared/strings';
import { extrasStrings } from '../_shared/extras-strings';

export interface BorderOptions {
  size: number;
  unit: 'px' | 'percent';
  color: string;
  output: OutputOptions;
}

export const defaultBorderOptions: BorderOptions = { size: 5, unit: 'percent', color: '#ffffff', output: { ...DEFAULT_OUTPUT_OPTIONS, quality: 90 } };

export const borderEngine: ToolEngine<BorderOptions> = {
  id: 'add-border',
  defaultOptions: defaultBorderOptions,
  async process(item: QueueItem, options: BorderOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const o = { ...defaultBorderOptions, ...options, output: { ...defaultBorderOptions.output, ...options.output } };
    const job: ImageJob = {
      autoOrient: true,
      rotate: 0,
      flipH: false,
      flipV: false,
      border: { size: Math.max(0, o.size), unit: o.unit, color: o.color },
      output: buildOutputSpec(o.output, item),
      frames: 'first',
      stripMetadata: o.output.stripMetadata,
    };
    return processImage(item, job, ctx);
  },
  dispose: disposeImageWorkers,
};

function Panel({ options, onChange, locale }: OptionsPanelProps<BorderOptions>) {
  const s = extrasStrings(locale);
  const ts = toolStrings(locale);
  const o = { ...defaultBorderOptions, ...options, output: { ...defaultBorderOptions.output, ...options.output } };
  const set = (patch: Partial<BorderOptions>) => onChange({ ...o, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.borderUnit}
        value={o.unit}
        onChange={(unit) => set({ unit, size: unit === 'px' ? 40 : 5 })}
        options={[
          { value: 'percent', label: s.percent },
          { value: 'px', label: s.px },
        ]}
      />
      {o.unit === 'percent' ? (
        <Slider label={s.borderSize} value={o.size} min={0} max={30} onChange={(v) => set({ size: v })} format={(v) => `${v}%`} data-testid="border-size" />
      ) : (
        <Input label={s.borderSize} type="number" inputMode="numeric" min={0} max={2000} value={o.size} onChange={(e) => set({ size: Math.max(0, Number(e.target.value) || 0) })} suffix="px" data-testid="border-px" />
      )}
      <Input label={s.borderColor} type="color" value={o.color} onChange={(e) => set({ color: e.target.value })} className="h-11 w-full cursor-pointer p-1" />
      <OutputFields value={o.output} onChange={(output) => set({ output })} s={ts} formats={['keep', 'jpeg', 'png', 'webp', 'avif']} />
    </div>
  );
}

const module: ToolModule<BorderOptions> = { engine: borderEngine, OptionsPanel: Panel };
export default module;
