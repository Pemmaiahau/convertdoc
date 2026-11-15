import { formatDateStamp } from './format';

export const DEFAULT_NAME_PATTERN = '{name}';

export interface NameVars {
  /** Original file name without extension. */
  name: string;
  /** Output extension without dot. */
  ext: string;
  width?: number;
  height?: number;
  /** 1-based position in the batch. */
  index?: number;
  date?: string;
  /** Tool-specific extras, e.g. {page}. */
  [key: string]: string | number | undefined;
}

/** Split "photo.final.JPG" into { base: "photo.final", ext: "jpg" }. */
export function splitName(filename: string): { base: string; ext: string } {
  const i = filename.lastIndexOf('.');
  if (i <= 0 || i === filename.length - 1) return { base: filename, ext: '' };
  return { base: filename.slice(0, i), ext: filename.slice(i + 1).toLowerCase() };
}

/** Remove characters that are illegal in file names on Windows/macOS/Linux. */
export function sanitizeFilename(name: string): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/, '');
  return cleaned.length ? cleaned.slice(0, 180) : 'file';
}

/**
 * Render a pattern such as "{name}_{width}x{height}" into a full file name.
 * Unknown placeholders are removed. The extension is always appended.
 */
export function renderFilename(pattern: string, vars: NameVars): string {
  const table: Record<string, string | number | undefined> = { date: formatDateStamp(), ...vars };
  let out = (pattern || DEFAULT_NAME_PATTERN).replace(/\{(\w+)\}/g, (_m, key: string) => {
    const v = table[key];
    return v == null ? '' : String(v);
  });
  // Collapse artefacts left by empty placeholders: "a__b", "_a" etc.
  out = out.replace(/_{2,}/g, '_').replace(/^[_\-\s]+|[_\-\s]+$/g, '');
  if (!out) out = vars.name || 'file';
  const base = sanitizeFilename(out);
  return vars.ext ? `${base}.${vars.ext}` : base;
}

/** Ensure unique names within a batch by appending (1), (2), ... */
export function dedupeNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((n) => {
    const count = seen.get(n) ?? 0;
    seen.set(n, count + 1);
    if (count === 0) return n;
    const { base, ext } = splitName(n);
    return ext ? `${base} (${count}).${ext}` : `${base} (${count})`;
  });
}
