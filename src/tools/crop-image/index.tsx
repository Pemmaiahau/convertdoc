import type { OptionsPanelProps, ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import { disposeImageWorkers, probeFile, processImage } from '@/lib/image/engine';
import { orientationSwapsAxes, type Rect } from '@/lib/image/raw';
import type { ImageJob } from '@/lib/image/types';
import { buildOutputSpec, DEFAULT_OUTPUT_OPTIONS, type OutputOptions } from '../_shared/output';
import { OutputFields } from '../_shared/OutputFields';
import { toolStrings } from '../_shared/strings';
import { CropEditor } from './CropEditor';
import { useOptionsSetter } from '../_shared/useOptionsSetter';

export type RatioId = 'free' | '1:1' | '4:5' | '3:2' | '4:3' | '16:9' | '9:16' | 'passport';

export const RATIOS: { id: RatioId; value: number | null }[] = [
  { id: 'free', value: null },
  { id: '1:1', value: 1 },
  { id: '4:5', value: 4 / 5 },
  { id: '3:2', value: 3 / 2 },
  { id: '4:3', value: 4 / 3 },
  { id: '16:9', value: 16 / 9 },
  { id: '9:16', value: 9 / 16 },
  { id: 'passport', value: 35 / 45 },
];

export interface CropOptions {
  ratio: RatioId;
  /** Crop rectangle per queue item id, in source pixels after EXIF orientation. */
  crops: Record<string, Rect>;
  output: OutputOptions;
}

export const defaultCropOptions: CropOptions = {
  ratio: 'free',
  crops: {},
  output: { ...DEFAULT_OUTPUT_OPTIONS, quality: 92 },
};

export const cropEngine: ToolEngine<CropOptions> = {
  id: 'crop-image',
  defaultOptions: defaultCropOptions,
  async process(item: QueueItem, options: CropOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const opts = { ...defaultCropOptions, ...options, output: { ...defaultCropOptions.output, ...options.output } };
    let crop = opts.crops[item.id];
    if (!crop) {
      // No selection yet: crop the largest centred rectangle of the chosen ratio.
      const ratio = RATIOS.find((r) => r.id === opts.ratio)?.value ?? null;
      let { width, height } = item;
      if (!width || !height) {
        const p = await probeFile(item.file);
        [width, height] = orientationSwapsAxes(p.orientation) ? [p.height, p.width] : [p.width, p.height];
      }
      crop = centredRect(width, height, ratio);
    }
    const job: ImageJob = {
      autoOrient: true,
      rotate: 0,
      flipH: false,
      flipV: false,
      crop,
      output: buildOutputSpec(opts.output, item),
      frames: 'first',
      stripMetadata: opts.output.stripMetadata,
    };
    return processImage(item, job, ctx);
  },
  dispose: disposeImageWorkers,
};

export function centredRect(width: number, height: number, ratio: number | null): Rect {
  if (!ratio) return { x: 0, y: 0, width, height };
  let w = width;
  let h = Math.round(w / ratio);
  if (h > height) {
    h = height;
    w = Math.round(h * ratio);
  }
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h };
}

function CropOptionsPanel({ options, onChange, items, locale }: OptionsPanelProps<CropOptions>) {
  const s = toolStrings(locale);
  const o = { ...defaultCropOptions, ...options, output: { ...defaultCropOptions.output, ...options.output } };
  const set = useOptionsSetter(o, onChange);
  const item = items[0];
  return (
    <div className="flex flex-col gap-4">
      {item ? (
        <CropEditor
          key={item.id}
          item={item}
          ratio={o.ratio}
          crop={o.crops[item.id]}
          onRatio={(ratio) => set({ ratio })}
          onCrop={(rect) => set({ crops: { ...o.crops, [item.id]: rect } })}
          s={s}
        />
      ) : null}
      <OutputFields value={o.output} onChange={(output) => set({ output })} s={s} formats={['keep', 'jpeg', 'png', 'webp', 'avif']} />
    </div>
  );
}

const module: ToolModule<CropOptions> = { engine: cropEngine, OptionsPanel: CropOptionsPanel };
export default module;
