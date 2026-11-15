import { useMemo } from 'react';
import type { OptionsPanelProps } from '@/tools/types';
import { Input, Segmented, Select, Slider, Switch } from '@/components/ui/Field';
import { getDictionary } from '@/i18n';
import { fitAspect, fromPixels, STANDARD_DPIS, type LengthUnit } from '@/lib/units';
import { OutputFields, TargetSizeFields } from '../_shared/OutputFields';
import { toolStrings } from '../_shared/strings';
import { computeTarget, defaultResizeOptions, type ResizeOptions } from './index';
import { findPreset, presetGroups, presetPixels } from './presets';

export function ResizeOptionsPanel({ options, onChange, items, locale }: OptionsPanelProps<ResizeOptions>) {
  const s = toolStrings(locale);
  const dict = getDictionary(locale);
  const o = { ...defaultResizeOptions, ...options, output: { ...defaultResizeOptions.output, ...options.output } };
  const set = (patch: Partial<ResizeOptions>) => onChange({ ...o, ...patch });
  const first = items.find((i) => i.width && i.height);
  const ref = first ? { width: first.width!, height: first.height! } : undefined;

  const groupLabel: Record<string, string> = { social: s.presetsSocial, india: s.presetsIndia, visa: s.presetsVisa, generic: s.presetsGeneric };
  const presetOptions = useMemo(
    () => [{ value: '', label: '—' }, ...presetGroups.flatMap((g) => g.presets.map((p) => ({ value: p.id, label: `${groupLabel[g.id]}: ${p.name}` })))],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [locale],
  );
  const preset = o.mode === 'preset' ? findPreset(o.presetId) : undefined;
  const preview = ref ? computeTarget(o, ref, first?.id) : undefined;

  const onWidth = (v: string) => {
    const w = Number(v) || undefined;
    if (o.lockRatio && ref && w) set({ width: w, height: fitAspect(ref, w).height });
    else set({ width: w });
  };
  const onHeight = (v: string) => {
    const h = Number(v) || undefined;
    if (o.lockRatio && ref && h) set({ height: h, width: fitAspect(ref, undefined, h).width });
    else set({ height: h });
  };

  return (
    <div className="flex flex-col gap-4">
      <Segmented
        label={s.mode}
        value={o.mode}
        onChange={(mode) => set({ mode, separate: false })}
        options={[
          { value: 'px', label: s.modePx },
          { value: 'percent', label: s.modePercent },
          { value: 'physical', label: s.modePhysical },
          { value: 'preset', label: s.modePreset },
        ]}
      />

      {o.mode === 'px' ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Input label={s.width} type="number" inputMode="numeric" min={1} value={o.width ?? ''} onChange={(e) => onWidth(e.target.value)} suffix="px" data-testid="resize-width" />
            <Input label={s.height} type="number" inputMode="numeric" min={1} value={o.height ?? ''} onChange={(e) => onHeight(e.target.value)} suffix="px" data-testid="resize-height" />
          </div>
          <Switch label={s.lockRatio} checked={o.lockRatio} onChange={(v) => set({ lockRatio: v })} />
          {!o.lockRatio ? <FitFields o={o} set={set} s={s} /> : null}
          {items.length > 1 ? (
            <Switch label={s.perImage} help={s.perImageHelp} checked={o.separate} onChange={(v) => set({ separate: v })} data-testid="per-image" />
          ) : null}
          {o.separate ? (
            <ul className="flex flex-col gap-2">
              {items.map((it) => {
                const p = o.perItem[it.id] ?? {};
                const base = it.width && it.height ? { width: it.width, height: it.height } : undefined;
                return (
                  <li key={it.id} className="rounded-xl border border-border p-2">
                    <p className="mb-1 truncate text-xs text-fg-muted" title={it.name}>
                      {it.name} {base ? `(${base.width}×${base.height})` : ''}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <Input
                        label={s.width}
                        type="number"
                        min={1}
                        value={p.width ?? ''}
                        onChange={(e) => {
                          const w = Number(e.target.value) || undefined;
                          set({ perItem: { ...o.perItem, [it.id]: base && w ? fitAspect(base, w) : { ...p, width: w } } });
                        }}
                        suffix="px"
                      />
                      <Input
                        label={s.height}
                        type="number"
                        min={1}
                        value={p.height ?? ''}
                        onChange={(e) => {
                          const h = Number(e.target.value) || undefined;
                          set({ perItem: { ...o.perItem, [it.id]: base && h ? fitAspect(base, undefined, h) : { ...p, height: h } } });
                        }}
                        suffix="px"
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </>
      ) : null}

      {o.mode === 'percent' ? <Slider label={s.percent} value={o.percent} min={1} max={400} onChange={(v) => set({ percent: v })} format={(v) => `${v}%`} data-testid="resize-percent" /> : null}

      {o.mode === 'physical' ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Input label={s.width} type="number" inputMode="decimal" min={0.1} step={0.1} value={o.physWidth} onChange={(e) => set({ physWidth: Number(e.target.value) || 0 })} suffix={o.unit} data-testid="phys-width" />
            <Input label={s.height} type="number" inputMode="decimal" min={0.1} step={0.1} value={o.physHeight} onChange={(e) => set({ physHeight: Number(e.target.value) || 0 })} suffix={o.unit} data-testid="phys-height" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Select
              label={s.unit}
              value={o.unit}
              options={[
                { value: 'cm', label: 'cm' },
                { value: 'mm', label: 'mm' },
                { value: 'in', label: 'inch' },
              ]}
              onChange={(e) => {
                const unit = e.target.value as LengthUnit;
                // convert the current values so the physical size is unchanged
                const wPx = o.physWidth && o.unit !== 'px' ? Math.round((o.physWidth / (o.unit === 'cm' ? 2.54 : o.unit === 'mm' ? 25.4 : 1)) * o.dpi) : 0;
                const hPx = o.physHeight && o.unit !== 'px' ? Math.round((o.physHeight / (o.unit === 'cm' ? 2.54 : o.unit === 'mm' ? 25.4 : 1)) * o.dpi) : 0;
                set({ unit, physWidth: wPx ? round2(fromPixels(wPx, unit, o.dpi)) : o.physWidth, physHeight: hPx ? round2(fromPixels(hPx, unit, o.dpi)) : o.physHeight });
              }}
            />
            <Select label={s.dpi} value={String(o.dpi)} options={[...STANDARD_DPIS.map((d) => ({ value: String(d), label: `${d}` })), ...(STANDARD_DPIS.includes(o.dpi as 72) ? [] : [{ value: String(o.dpi), label: `${o.dpi}` }])]} onChange={(e) => set({ dpi: Number(e.target.value) })} help={s.dpiHelp} data-testid="dpi" />
          </div>
          <Input label={`${s.dpi} (custom)`} type="number" inputMode="numeric" min={1} max={2400} value={o.dpi} onChange={(e) => set({ dpi: Math.max(1, Number(e.target.value) || 72) })} />
          <FitFields o={o} set={set} s={s} />
        </>
      ) : null}

      {o.mode === 'preset' ? (
        <>
          <Select label={s.preset} value={o.presetId} options={presetOptions} onChange={(e) => set({ presetId: e.target.value })} data-testid="preset" />
          {preset ? (
            <p className="rounded-xl bg-surface-2 p-3 text-xs text-fg-muted" data-testid="preset-info">
              {(() => {
                const px = presetPixels(preset.preset);
                return `${px.width}×${px.height} px${px.dpi ? ` @ ${px.dpi} DPI` : ''}`;
              })()}
              {preset.preset.maxKb ? ` · ${preset.preset.minKb ? `${preset.preset.minKb}–` : '≤ '}${preset.preset.maxKb} KB` : ''}
              {preset.group.verify ? <span className="mt-1 block font-medium text-warning">{s.presetVerify}</span> : null}
            </p>
          ) : null}
        </>
      ) : null}

      <Switch label={s.noEnlarge} checked={o.noEnlarge} onChange={(v) => set({ noEnlarge: v })} />

      {preview && ref ? (
        <p className="text-xs text-fg-subtle" data-testid="resize-preview">
          {s.current}: {ref.width}×{ref.height} → {s.outputDims}: {preview.width}×{preview.height}
          {preview.dpi ? ` @ ${preview.dpi} DPI` : ''}
        </p>
      ) : null}

      <TargetSizeFields enabled={o.targetEnabled} maxKb={o.targetMaxKb} minKb={o.targetMinKb} onChange={(t) => set({ targetEnabled: t.enabled, targetMaxKb: t.maxKb, targetMinKb: t.minKb })} s={s} />

      <OutputFields value={o.output} onChange={(output) => set({ output })} s={s} formats={['keep', 'jpeg', 'png', 'webp', 'avif']} />
      <p className="sr-only">{dict.tool.settings}</p>
    </div>
  );
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function FitFields({ o, set, s }: { o: ResizeOptions; set: (p: Partial<ResizeOptions>) => void; s: ReturnType<typeof toolStrings> }) {
  return (
    <>
      <Segmented
        label={s.fit}
        value={o.fit}
        onChange={(fit) => set({ fit })}
        options={[
          { value: 'contain', label: s.fitContain },
          { value: 'cover', label: s.fitCover },
          { value: 'stretch', label: s.fitStretch },
        ]}
      />
      {o.fit === 'contain' ? (
        <div className="flex items-end gap-2">
          <Input label={s.padColour} type="color" value={o.padColour} onChange={(e) => set({ padColour: e.target.value })} className="h-11 w-full cursor-pointer p-1" wrapClassName="flex-1" disabled={o.padTransparent} />
          <Switch label={s.transparent} checked={o.padTransparent} onChange={(v) => set({ padTransparent: v })} className="pb-2" />
        </div>
      ) : null}
    </>
  );
}
