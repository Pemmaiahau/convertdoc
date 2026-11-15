import type { ProcessContext, ProcessOutput, QueueItem, ToolEngine, ToolModule } from '@/tools/types';
import type { LengthUnit, FitMode } from '@/lib/units';
import { fitAspect, scaleByPercent, toPixels } from '@/lib/units';
import { disposeImageWorkers, probeFile, processImage } from '@/lib/image/engine';
import { orientationSwapsAxes } from '@/lib/image/raw';
import type { ImageJob } from '@/lib/image/types';
import { buildOutputSpec, DEFAULT_OUTPUT_OPTIONS, kbToBytes, type OutputOptions } from '../_shared/output';
import { findPreset, presetPixels } from './presets';
import { ResizeOptionsPanel } from './OptionsPanel';

export type ResizeMode = 'px' | 'percent' | 'physical' | 'preset';

export interface PerItemSize {
  width?: number;
  height?: number;
}

export interface ResizeOptions {
  mode: ResizeMode;
  width?: number;
  height?: number;
  lockRatio: boolean;
  percent: number;
  physWidth: number;
  physHeight: number;
  unit: LengthUnit;
  dpi: number;
  fit: FitMode;
  padColour: string;
  padTransparent: boolean;
  noEnlarge: boolean;
  presetId: string;
  separate: boolean;
  perItem: Record<string, PerItemSize>;
  output: OutputOptions;
  targetEnabled: boolean;
  targetMaxKb: number;
  targetMinKb: number;
}

export const defaultResizeOptions: ResizeOptions = {
  mode: 'px',
  width: 1080,
  height: undefined,
  lockRatio: true,
  percent: 50,
  physWidth: 3.5,
  physHeight: 4.5,
  unit: 'cm',
  dpi: 300,
  fit: 'contain',
  padColour: '#ffffff',
  padTransparent: false,
  noEnlarge: false,
  presetId: '',
  separate: false,
  perItem: {},
  output: DEFAULT_OUTPUT_OPTIONS,
  targetEnabled: false,
  targetMaxKb: 50,
  targetMinKb: 0,
};

/** Compute the target pixel size for an item from the options. Exported for tests. */
export function computeTarget(opts: ResizeOptions, original: { width: number; height: number }, itemId?: string): { width: number; height: number; dpi?: number; fit: FitMode } {
  if (opts.separate && itemId && opts.perItem[itemId]) {
    const p = opts.perItem[itemId]!;
    const size = fitAspect(original, p.width || undefined, p.height || undefined);
    return { ...size, fit: opts.fit };
  }
  switch (opts.mode) {
    case 'percent':
      return { ...scaleByPercent(original, Math.max(1, opts.percent)), fit: 'stretch' };
    case 'physical': {
      const width = toPixels(opts.physWidth, opts.unit, opts.dpi);
      const height = toPixels(opts.physHeight, opts.unit, opts.dpi);
      return { width, height, dpi: opts.dpi, fit: opts.fit };
    }
    case 'preset': {
      const found = findPreset(opts.presetId);
      if (!found) return { ...original, fit: opts.fit };
      const px = presetPixels(found.preset);
      return { width: px.width, height: px.height, dpi: px.dpi, fit: found.preset.fit ?? 'cover' };
    }
    default: {
      const w = opts.width || undefined;
      const h = opts.height || undefined;
      if (!w && !h) return { ...original, fit: opts.fit };
      const size = opts.lockRatio ? fitAspect(original, w, h) : { width: w ?? original.width, height: h ?? original.height };
      return { ...size, fit: opts.lockRatio ? 'stretch' : opts.fit };
    }
  }
}

async function dimensionsOf(item: QueueItem): Promise<{ width: number; height: number }> {
  if (item.width && item.height) return { width: item.width, height: item.height };
  const p = await probeFile(item.file);
  return orientationSwapsAxes(p.orientation) ? { width: p.height, height: p.width } : { width: p.width, height: p.height };
}

export const resizeEngine: ToolEngine<ResizeOptions> = {
  id: 'resize-image',
  defaultOptions: defaultResizeOptions,
  async process(item: QueueItem, options: ResizeOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    const opts = { ...defaultResizeOptions, ...options, output: { ...DEFAULT_OUTPUT_OPTIONS, ...options.output } };
    const original = await dimensionsOf(item);
    const target = computeTarget(opts, original, item.id);
    const preset = opts.mode === 'preset' ? findPreset(opts.presetId)?.preset : undefined;
    const output = buildOutputSpec(opts.output, item, {
      dpi: target.dpi,
      ...(preset?.format && opts.output.format === 'keep' ? { format: preset.format } : {}),
    });
    const targetEnabled = opts.targetEnabled || !!preset?.maxKb;
    const maxKb = opts.targetEnabled ? opts.targetMaxKb : (preset?.maxKb ?? 0);
    const minKb = opts.targetEnabled ? opts.targetMinKb : (preset?.minKb ?? 0);
    const job: ImageJob = {
      autoOrient: true,
      rotate: 0,
      flipH: false,
      flipV: false,
      resize: {
        width: target.width,
        height: target.height,
        fit: target.fit,
        background: opts.padTransparent ? null : opts.padColour,
        noEnlarge: opts.noEnlarge || !!preset?.noEnlarge,
      },
      output,
      targetSize: targetEnabled && maxKb > 0 ? { maxBytes: kbToBytes(maxKb), minBytes: minKb > 0 ? kbToBytes(minKb) : undefined } : undefined,
      frames: 'first',
      stripMetadata: opts.output.stripMetadata,
    };
    return processImage(item, job, ctx, { width: target.width, height: target.height });
  },
  dispose: disposeImageWorkers,
};

const module: ToolModule<ResizeOptions> = { engine: resizeEngine, OptionsPanel: ResizeOptionsPanel };
export default module;
