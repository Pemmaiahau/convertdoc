/**
 * Core types shared by the tool registry, the file queue and every tool engine.
 */
import type { ComponentType } from 'react';
import type { Locale } from '@/i18n/types';

export type ToolCategory = 'image' | 'pdf' | 'office';
export type ToolStatus = 'ready' | 'soon' | 'beta';
export type ToolBadge = 'ai' | 'beta' | 'new';

export interface FaqItem {
  q: string;
  a: string;
}

export interface AcceptSpec {
  /** MIME types (may include wildcards like image/*). */
  mime: readonly string[];
  /** Lower-case extensions including the dot, e.g. '.heic'. */
  ext: readonly string[];
  /** Human label for the UI, e.g. 'JPG, PNG, WebP, HEIC'. */
  label: string;
}

export interface ToolLimits {
  maxFiles: number;
  /** Bytes. */
  maxFileSize: number;
}

export interface ToolDefinition {
  /** URL slug and stable id, e.g. 'resize-image'. */
  slug: string;
  category: ToolCategory;
  /** Icon name from src/components/icons.ts */
  icon: string;
  /** Build phase that delivers this tool (documentation only). */
  phase: number;
  status: ToolStatus;
  badges?: readonly ToolBadge[];
  accept: AcceptSpec;
  limits: ToolLimits;
  /** Whether the tool takes many files (batch) or exactly one. */
  multiFile: boolean;
  /** The order of files matters (merge, image -> PDF): show reorder controls. */
  ordered?: boolean;
  /** English copy (other locales override via src/i18n/tools.<locale>.ts). */
  name: string;
  /** Short, 1-line description for cards and meta description. */
  tagline: string;
  /** Longer description for the tool page intro. */
  description: string;
  keywords: readonly string[];
  howTo: readonly string[];
  faq: readonly FaqItem[];
  related: readonly string[];
  /** Search aliases, e.g. 'shrink', 'scale'. */
  aliases?: readonly string[];
  /**
   * Lazy loader for the tool's UI module (options panel + engine).
   * When omitted, the generic shell with the pass-through engine is used.
   */
  load?: () => Promise<{ default: ToolModule }>;
}

/* ---------- Processing pipeline ---------- */

export type QueueStatus = 'queued' | 'processing' | 'done' | 'error' | 'cancelled';

export interface ProcessOutput {
  blob: Blob;
  name: string;
  /** For images: output dimensions (used in naming patterns and previews). */
  width?: number;
  height?: number;
  /** Extra outputs (e.g. split PDF produces many files). */
  extras?: { blob: Blob; name: string }[];
  /** Free-form info shown in the result card (e.g. "Quality 82"). */
  note?: string;
  /** Extracted text (OCR, PDF → Word) for display in the options panel. */
  text?: string;
}

export interface QueueItem {
  id: string;
  file: File;
  name: string;
  size: number;
  type: string;
  status: QueueStatus;
  /** 0..100 */
  progress: number;
  error?: string;
  output?: ProcessOutput;
  /** Object URL for a thumbnail preview, if the file is an image. */
  thumbnailUrl?: string;
  /** Image dimensions when known. */
  width?: number;
  height?: number;
  addedAt: number;
  /** Per-item option overrides (for "separate settings per image"). */
  overrides?: Record<string, unknown>;
}

export interface ProcessContext {
  signal: AbortSignal;
  onProgress: (percent: number) => void;
  /** Index of the item in the batch (for {index} naming). */
  index: number;
  /** Filename pattern from the shared settings. */
  namePattern: string;
}

/**
 * A tool engine turns one input file into one (or more) output files.
 * Heavy work must happen in a Web Worker; the engine's `process` runs on the
 * main thread only to orchestrate.
 */
export interface ToolEngine<Options = Record<string, unknown>> {
  id: string;
  defaultOptions: Options;
  process(input: QueueItem, options: Options, ctx: ProcessContext): Promise<ProcessOutput>;
  /**
   * Combine every queued file into one output (merge, image -> PDF). When
   * present, the queue calls this once instead of `process` per item and
   * attaches the output to the first item.
   */
  processBatch?(inputs: QueueItem[], options: Options, ctx: ProcessContext): Promise<ProcessOutput>;
  /** Release workers and caches. */
  dispose?(): void;
}

export interface OptionsPanelProps<Options> {
  options: Options;
  onChange: (next: Options) => void;
  items: QueueItem[];
  locale: Locale;
}

export interface ToolModule<Options = Record<string, unknown>> {
  engine: ToolEngine<Options>;
  /** React component rendering the options panel for this tool. */
  OptionsPanel?: ComponentType<OptionsPanelProps<Options>>;
  /** The panel is a full-width editor shown above the file list. */
  wide?: boolean;
}

export const MB = 1024 * 1024;
export const KB = 1024;
