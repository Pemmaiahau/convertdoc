import type { ToolModule } from './types';

/**
 * Slug → lazy import of the tool's module (engine + options panel).
 * Kept separate from the registry so the ToolShell island only bundles the
 * tiny map, and Vite can code-split each tool into its own chunk.
 *
 * Tools without an entry use the pass-through engine (see ToolShell).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const toolLoaders: Record<string, () => Promise<{ default: ToolModule<any> }>> = {
  'resize-image': () => import('./resize-image'),
  'compress-image': () => import('./compress-image'),
  'convert-image': () => import('./convert-image'),
  'crop-image': () => import('./crop-image'),
  'rotate-image': () => import('./rotate-image'),
  'exif-remover': () => import('./exif-remover'),
  'image-to-pdf': () => import('./image-to-pdf'),
  'edit-pdf': () => import('./edit-pdf'),
  'split-pdf': () => import('./split-pdf'),
  'merge-pdf': () => import('./merge-pdf'),
  'organize-pdf': () => import('./organize-pdf'),
  'pdf-to-jpg': () => import('./pdf-to-jpg'),
  'compress-pdf': () => import('./compress-pdf'),
  'rotate-pdf': () => import('./rotate-pdf'),
  'add-page-numbers': () => import('./add-page-numbers'),
  'watermark-pdf': () => import('./watermark-pdf'),
  'edit-pdf-metadata': () => import('./edit-pdf-metadata'),
  'protect-pdf': () => import('./protect-pdf'),
  'unlock-pdf': () => import('./unlock-pdf'),
  'word-to-pdf': () => import('./word-to-pdf'),
  'excel-to-pdf': () => import('./excel-to-pdf'),
  'powerpoint-to-pdf': () => import('./powerpoint-to-pdf'),
  'pdf-to-word': () => import('./pdf-to-word'),
  ocr: () => import('./ocr'),
  'watermark-image': () => import('./watermark-image'),
  'add-border': () => import('./add-border'),
  'passport-photo': () => import('./passport-photo'),
  'remove-background': () => import('./remove-background'),
  'sign-pdf': () => import('./sign-pdf'),
  'fill-pdf-form': () => import('./fill-pdf-form'),
};
