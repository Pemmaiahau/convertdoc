import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { disposeImageWorkers, processImage } from '@/lib/image/engine';
import type { ImageJob } from '@/lib/image/types';
import { Segmented, Switch } from '@/components/ui/Field';
import { buildOutputSpec, DEFAULT_OUTPUT_OPTIONS, type OutputOptions } from '../_shared/output';
import { OutputFields } from '../_shared/OutputFields';
import { toolStrings } from '../_shared/strings';

export interface RotateOptions {
  rotate: 0 | 90 | 180 | 270;
  flipH: boolean;
  flipV: boolean;
  autoOrient: boolean;
  output: OutputOptions;
}

export const defaultRotateOptions: RotateOptions = {
  rotate: 90,
  flipH: false,
  flipV: false,
  autoOrient: true,
  output: { ...DEFAULT_OUTPUT_OPTIONS, quality: 92, stripMetadata: false },
};

export const rotateEngine: ToolEngine<RotateOptions> = {
  id: 'rotate-image',
  defaultOptions: defaultRotateOptions,
  async process(item: QueueItem, options: RotateOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const opts = { ...defaultRotateOptions, ...options, output: { ...defaultRotateOptions.output, ...options.output } };
    const job: ImageJob = {
      autoOrient: opts.autoOrient,
      rotate: opts.rotate,
      flipH: opts.flipH,
      flipV: opts.flipV,
      output: buildOutputSpec(opts.output, item),
      frames: 'all',
      stripMetadata: opts.output.stripMetadata,
    };
    return processImage(item, job, ctx);
  },
  dispose: disposeImageWorkers,
};

function RotateOptionsPanel({ options, onChange, locale }: OptionsPanelProps<RotateOptions>) {
  const s = toolStrings(locale);
  const o = { ...defaultRotateOptions, ...options, output: { ...defaultRotateOptions.output, ...options.output } };
  const set = (patch: Partial<RotateOptions>) => onChange({ ...o, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.rotate}
        value={String(o.rotate) as '0' | '90' | '180' | '270'}
        onChange={(v) => set({ rotate: Number(v) as RotateOptions['rotate'] })}
        options={[
          { value: '0', label: '0°' },
          { value: '90', label: '90°' },
          { value: '180', label: '180°' },
          { value: '270', label: '270°' },
        ]}
      />
      <Switch label={s.flipH} checked={o.flipH} onChange={(v) => set({ flipH: v })} />
      <Switch label={s.flipV} checked={o.flipV} onChange={(v) => set({ flipV: v })} />
      <Switch label={s.autoOrient} help={s.autoOrientHelp} checked={o.autoOrient} onChange={(v) => set({ autoOrient: v })} data-testid="auto-orient" />
      <OutputFields value={o.output} onChange={(output) => set({ output })} s={s} formats={['keep', 'jpeg', 'png', 'webp', 'avif']} />
    </div>
  );
}

const module: ToolModule<RotateOptions> = { engine: rotateEngine, OptionsPanel: RotateOptionsPanel };
export default module;
