import { Input, Select, Slider, Switch } from '@/components/ui/Field';
import { OUTPUT_FORMATS, formatInfo } from '@/lib/image/types';
import type { ToolStrings } from './strings';
import type { FormatChoice, OutputOptions } from './output';

export interface OutputFieldsProps {
  value: OutputOptions;
  onChange: (next: OutputOptions) => void;
  s: ToolStrings;
  /** Allow "keep original". */
  allowKeep?: boolean;
  /** Restrict the selectable formats. */
  formats?: FormatChoice[];
  showMetadata?: boolean;
  showPngLevel?: boolean;
}

export function OutputFields({ value, onChange, s, allowKeep = true, formats, showMetadata = true, showPngLevel = false }: OutputFieldsProps) {
  const set = (patch: Partial<OutputOptions>) => onChange({ ...value, ...patch });
  const list = (formats ?? (allowKeep ? ['keep', ...OUTPUT_FORMATS.map((f) => f.value)] : OUTPUT_FORMATS.map((f) => f.value))) as FormatChoice[];
  const options = list.map((f) => ({ value: f, label: f === 'keep' ? s.keepOriginal : formatInfo(f).label }));
  const fmt = value.format === 'keep' ? undefined : formatInfo(value.format);
  const hasQuality = !fmt || fmt.hasQuality;
  const canLossless = value.format === 'webp' || value.format === 'avif';
  const needsBackground = !fmt || !fmt.hasAlpha;

  return (
    <div className="flex flex-col gap-4">
      <Select label={s.outputFormat} value={value.format} options={options} onChange={(e) => set({ format: e.target.value as FormatChoice })} data-testid="output-format" />
      {hasQuality && !(canLossless && value.lossless) ? (
        <Slider label={s.quality} value={value.quality} min={1} max={100} onChange={(q) => set({ quality: q })} data-testid="quality" />
      ) : null}
      {canLossless ? <Switch label={s.lossless} help={s.losslessHelp} checked={value.lossless} onChange={(v) => set({ lossless: v })} /> : null}
      {needsBackground ? (
        <Input
          label={s.background}
          type="color"
          value={value.background}
          onChange={(e) => set({ background: e.target.value })}
          help={s.backgroundHelp}
          className="h-11 w-full cursor-pointer p-1"
        />
      ) : null}
      {showPngLevel && (value.format === 'png' || value.format === 'keep') ? (
        <Slider label={s.pngOptimise} value={value.pngOptimise} min={0} max={6} onChange={(v) => set({ pngOptimise: v })} help={s.pngOptimiseHelp} />
      ) : null}
      {showMetadata ? <Switch label={s.stripMetadata} help={s.stripMetadataHelp} checked={value.stripMetadata} onChange={(v) => set({ stripMetadata: v })} /> : null}
    </div>
  );
}

export interface TargetSizeFieldsProps {
  enabled: boolean;
  maxKb: number;
  minKb: number;
  onChange: (next: { enabled: boolean; maxKb: number; minKb: number }) => void;
  s: ToolStrings;
}

export function TargetSizeFields({ enabled, maxKb, minKb, onChange, s }: TargetSizeFieldsProps) {
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-surface-2 p-3">
      <Switch label={s.targetSize} help={s.targetSizeHelp} checked={enabled} onChange={(v) => onChange({ enabled: v, maxKb, minKb })} data-testid="target-enabled" />
      {enabled ? (
        <div className="grid grid-cols-2 gap-2">
          <Input label={s.maxKb} type="number" inputMode="numeric" min={1} value={maxKb} onChange={(e) => onChange({ enabled, maxKb: Number(e.target.value) || 1, minKb })} data-testid="target-max" />
          <Input label={s.minKb} type="number" inputMode="numeric" min={0} value={minKb || ''} onChange={(e) => onChange({ enabled, maxKb, minKb: Number(e.target.value) || 0 })} />
        </div>
      ) : null}
    </div>
  );
}
