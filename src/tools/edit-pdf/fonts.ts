/**
 * Fonts offered by Edit PDF: three standard PDF fonts, a few bundled open
 * fonts (downloaded only when used) and fonts the user uploads.
 */
import type { FontSource } from '@/lib/pdf/edit-types';

import roboto400 from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import roboto700 from '@fontsource/roboto/files/roboto-latin-700-normal.woff?url';
import roboto400i from '@fontsource/roboto/files/roboto-latin-400-italic.woff?url';
import roboto700i from '@fontsource/roboto/files/roboto-latin-700-italic.woff?url';
import open400 from '@fontsource/open-sans/files/open-sans-latin-400-normal.woff?url';
import open700 from '@fontsource/open-sans/files/open-sans-latin-700-normal.woff?url';
import open400i from '@fontsource/open-sans/files/open-sans-latin-400-italic.woff?url';
import open700i from '@fontsource/open-sans/files/open-sans-latin-700-italic.woff?url';
import lato400 from '@fontsource/lato/files/lato-latin-400-normal.woff?url';
import lato700 from '@fontsource/lato/files/lato-latin-700-normal.woff?url';
import lato400i from '@fontsource/lato/files/lato-latin-400-italic.woff?url';
import lato700i from '@fontsource/lato/files/lato-latin-700-italic.woff?url';
import mont400 from '@fontsource/montserrat/files/montserrat-latin-400-normal.woff?url';
import mont700 from '@fontsource/montserrat/files/montserrat-latin-700-normal.woff?url';
import mont400i from '@fontsource/montserrat/files/montserrat-latin-400-italic.woff?url';
import mont700i from '@fontsource/montserrat/files/montserrat-latin-700-italic.woff?url';
import merri400 from '@fontsource/merriweather/files/merriweather-latin-400-normal.woff?url';
import merri700 from '@fontsource/merriweather/files/merriweather-latin-700-normal.woff?url';
import merri400i from '@fontsource/merriweather/files/merriweather-latin-400-italic.woff?url';
import merri700i from '@fontsource/merriweather/files/merriweather-latin-700-italic.woff?url';
import mono400 from '@fontsource/roboto-mono/files/roboto-mono-latin-400-normal.woff?url';
import mono700 from '@fontsource/roboto-mono/files/roboto-mono-latin-700-normal.woff?url';
import mono400i from '@fontsource/roboto-mono/files/roboto-mono-latin-400-italic.woff?url';
import mono700i from '@fontsource/roboto-mono/files/roboto-mono-latin-700-italic.woff?url';
import dance400 from '@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff?url';
import dance700 from '@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff?url';
import deva400 from '@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff?url';
import deva700 from '@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-700-normal.woff?url';

export interface FontChoice {
  key: string;
  label: string;
  /** CSS font-family list used for the on-screen preview. */
  css: string;
  /** Standard font names: [regular, bold, italic, boldItalic]. */
  standard?: readonly [string, string, string, string];
  /** Font file URLs in the same order; missing styles fall back. */
  files?: readonly (string | undefined)[];
}

const bundled = (key: string, label: string, fallback: string, files: (string | undefined)[]): FontChoice => ({ key, label, css: `"pf-${key}", ${fallback}`, files });

export const BUILT_IN_FONTS: readonly FontChoice[] = [
  { key: 'helvetica', label: 'Helvetica / Arial', css: 'Helvetica, Arial, "Liberation Sans", sans-serif', standard: ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'] },
  { key: 'times', label: 'Times New Roman', css: '"Times New Roman", Times, "Liberation Serif", serif', standard: ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'] },
  { key: 'courier', label: 'Courier', css: '"Courier New", Courier, "Liberation Mono", monospace', standard: ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'] },
  bundled('roboto', 'Roboto', 'sans-serif', [roboto400, roboto700, roboto400i, roboto700i]),
  bundled('opensans', 'Open Sans', 'sans-serif', [open400, open700, open400i, open700i]),
  bundled('lato', 'Lato', 'sans-serif', [lato400, lato700, lato400i, lato700i]),
  bundled('montserrat', 'Montserrat', 'sans-serif', [mont400, mont700, mont400i, mont700i]),
  bundled('merriweather', 'Merriweather', 'serif', [merri400, merri700, merri400i, merri700i]),
  bundled('robotomono', 'Roboto Mono', 'monospace', [mono400, mono700, mono400i, mono700i]),
  bundled('dancing', 'Dancing Script (handwriting)', 'cursive', [dance400, dance700]),
  bundled('devanagari', 'Noto Sans Devanagari (हिन्दी)', 'sans-serif', [deva400, deva700]),
];

/** Uploaded fonts live only in memory for this visit. */
const uploaded = new Map<string, { choice: FontChoice; bytes: ArrayBuffer }>();

export const allFonts = (): FontChoice[] => [...BUILT_IN_FONTS, ...[...uploaded.values()].map((u) => u.choice)];

export const fontChoice = (key: string): FontChoice => allFonts().find((f) => f.key === key) ?? BUILT_IN_FONTS[0]!;

const styleIndex = (bold: boolean, italic: boolean) => (bold ? 1 : 0) + (italic ? 2 : 0);

const faces = new Map<string, Promise<void>>();

/** Make a bundled font available to the preview and to canvas drawing. */
export function loadFace(key: string, bold: boolean, italic: boolean): Promise<void> {
  const font = fontChoice(key);
  if (!font.files) return Promise.resolve();
  const url = font.files[styleIndex(bold, italic)] ?? font.files[bold ? 1 : 0] ?? font.files[0]!;
  const id = `${key}:${styleIndex(bold, italic)}`;
  let p = faces.get(id);
  if (!p) {
    const face = new FontFace(`pf-${key}`, `url(${url})`, { weight: bold ? '700' : '400', style: italic ? 'italic' : 'normal' });
    p = face.load().then((loaded) => void document.fonts.add(loaded));
    p.catch(() => faces.delete(id));
    faces.set(id, p);
  }
  return p;
}

export async function addUploadedFont(file: File): Promise<string> {
  if (file.size > 10 * 1024 * 1024) throw new Error('too large');
  const bytes = await file.arrayBuffer();
  const key = `upload-${uploaded.size + 1}`;
  const face = new FontFace(`pf-${key}`, bytes.slice(0));
  document.fonts.add(await face.load());
  uploaded.set(key, { bytes, choice: { key, label: file.name.replace(/\.(ttf|otf|woff)$/i, ''), css: `"pf-${key}", sans-serif` } });
  return key;
}

const downloads = new Map<string, Promise<ArrayBuffer>>();

/** The PDF font for a choice and style, plus its bytes when it is embedded. */
export async function fontSource(key: string, bold: boolean, italic: boolean): Promise<{ source: FontSource; bytes?: ArrayBuffer }> {
  const font = fontChoice(key);
  if (font.standard) return { source: { kind: 'standard', name: font.standard[styleIndex(bold, italic)]! } };
  const own = uploaded.get(key);
  if (own) return { source: { kind: 'embedded', id: key }, bytes: own.bytes };
  const url = font.files![styleIndex(bold, italic)] ?? font.files![bold ? 1 : 0] ?? font.files![0]!;
  let p = downloads.get(url);
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error('A font could not be downloaded. Check your connection.');
      return r.arrayBuffer();
    });
    p.catch(() => downloads.delete(url));
    downloads.set(url, p);
  }
  return { source: { kind: 'embedded', id: url }, bytes: await p };
}

export const cssFont = (key: string, size: number, bold: boolean, italic: boolean) => `${italic ? 'italic ' : ''}${bold ? '700' : '400'} ${size}px ${fontChoice(key).css}`;

let measurer: CanvasRenderingContext2D | null = null;

/** Width of one line of text, in the same units as `size`. */
export function textWidth(line: string, key: string, size: number, bold: boolean, italic: boolean): number {
  measurer ??= document.createElement('canvas').getContext('2d');
  if (!measurer) return line.length * size * 0.5;
  // Measure large and scale down: tiny canvas fonts are hinted unevenly.
  measurer.font = cssFont(key, 100, bold, italic);
  return (measurer.measureText(line).width * size) / 100;
}
