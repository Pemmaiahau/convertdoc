import type { FitMode } from '@/lib/units';
import { toPixels } from '@/lib/units';
import type { OutputFormat } from '@/lib/image/types';
import raw from './presets.json';

export interface Preset {
  id: string;
  name: string;
  width?: number;
  height?: number;
  widthMm?: number;
  heightMm?: number;
  dpi?: number;
  fit?: FitMode;
  format?: OutputFormat;
  maxKb?: number;
  minKb?: number;
  noEnlarge?: boolean;
}

export interface PresetGroup {
  id: 'social' | 'india' | 'visa' | 'generic';
  verify?: boolean;
  presets: Preset[];
}

export const presetGroups = (raw as { groups: PresetGroup[] }).groups;

export function findPreset(id: string): { preset: Preset; group: PresetGroup } | undefined {
  for (const group of presetGroups) {
    const preset = group.presets.find((p) => p.id === id);
    if (preset) return { preset, group };
  }
  return undefined;
}

/** Resolve a preset to output pixels (physical sizes use their DPI). */
export function presetPixels(p: Preset): { width: number; height: number; dpi?: number } {
  if (p.widthMm && p.heightMm) {
    const dpi = p.dpi ?? 300;
    return { width: toPixels(p.widthMm, 'mm', dpi), height: toPixels(p.heightMm, 'mm', dpi), dpi };
  }
  return { width: p.width ?? 0, height: p.height ?? 0, dpi: p.dpi };
}
