import { Segmented, Slider } from '@/components/ui/Field';
import type { OfficeStrings } from './office-strings';

export interface PathFieldsProps {
  path: 'vector' | 'direct';
  scale: number;
  quality: number;
  onChange: (next: { path: 'vector' | 'direct'; scale: number; quality: number }) => void;
  s: OfficeStrings;
}

/** Vector (print) vs direct (rasterised) output selector with the Save-as-PDF how-to. */
export function PathFields({ path, scale, quality, onChange, s }: PathFieldsProps) {
  return (
    <div className="flex flex-col gap-3">
      <Segmented
        label={s.outputPath}
        value={path}
        onChange={(p) => onChange({ path: p, scale, quality })}
        options={[
          { value: 'vector', label: s.vector },
          { value: 'direct', label: s.direct },
        ]}
        data-testid="office-path"
      />
      <p className="text-xs text-fg-subtle">{path === 'vector' ? s.vectorHelp : s.directHelp}</p>
      {path === 'vector' ? (
        <details className="rounded-xl bg-surface-2 p-3 text-xs text-fg-muted">
          <summary className="cursor-pointer font-medium text-fg">{s.howToSave}</summary>
          <ul className="mt-2 flex list-disc flex-col gap-1 pl-4">
            <li>{s.howDesktop}</li>
            <li>{s.howAndroid}</li>
            <li>{s.howIos}</li>
          </ul>
          <p className="mt-2">{s.printFallback}</p>
        </details>
      ) : (
        <>
          <Slider label={s.scale} value={scale} min={1} max={3} step={0.5} onChange={(v) => onChange({ path, scale: v, quality })} format={(v) => `${v}×`} help={s.scaleHelp} />
          <Slider label={s.quality} value={quality} min={50} max={95} onChange={(v) => onChange({ path, scale, quality: v })} />
        </>
      )}
      <p className="text-xs text-fg-subtle">{s.honesty}</p>
    </div>
  );
}
