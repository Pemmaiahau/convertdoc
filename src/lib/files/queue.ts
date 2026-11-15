import { create } from 'zustand';
import type { ProcessOutput, QueueItem, ToolEngine } from '@/tools/types';
import { uid } from '../format';
import { renderFilename, splitName, dedupeNames } from '../filename';
import { workerConcurrency } from './memory';

export interface QueueState {
  items: QueueItem[];
  running: boolean;
  /** Overall 0..100 across the batch. */
  overall: number;
  add: (files: File[]) => QueueItem[];
  remove: (id: string) => void;
  clear: () => void;
  update: (id: string, patch: Partial<QueueItem>) => void;
  reorder: (from: number, to: number) => void;
  cancel: (id: string) => void;
  cancelAll: () => void;
  /** Reset an item (or all failed) to queued. */
  retry: (id?: string) => void;
  /**
   * Run `engine` over every queued item with the given options.
   * Items already done are skipped. Resolves when everything settles.
   */
  run: <O>(engine: ToolEngine<O>, options: O, namePattern: string) => Promise<void>;
}

const controllers = new Map<string, AbortController>();

function isImage(file: File): boolean {
  return file.type.startsWith('image/') || /\.(jpe?g|png|webp|avif|gif|bmp|svg|heic|heif|tiff?|ico)$/i.test(file.name);
}

/** Browsers can only decode some formats natively for thumbnails. */
function canThumbnail(file: File): boolean {
  return /^image\/(jpeg|png|webp|gif|bmp|svg\+xml|avif)$/.test(file.type);
}

export const useQueue = create<QueueState>((set, get) => ({
  items: [],
  running: false,
  overall: 0,

  add(files) {
    const added: QueueItem[] = files.map((file) => ({
      id: uid(),
      file,
      name: file.name,
      size: file.size,
      type: file.type,
      status: 'queued',
      progress: 0,
      addedAt: Date.now(),
      thumbnailUrl: isImage(file) && canThumbnail(file) ? URL.createObjectURL(file) : undefined,
    }));
    set((s) => ({ items: [...s.items, ...added] }));
    // Measure image dimensions lazily.
    for (const item of added) {
      if (item.thumbnailUrl) {
        const img = new Image();
        img.onload = () => get().update(item.id, { width: img.naturalWidth, height: img.naturalHeight });
        img.src = item.thumbnailUrl;
      }
    }
    return added;
  },

  remove(id) {
    get().cancel(id);
    set((s) => {
      const item = s.items.find((i) => i.id === id);
      if (item?.thumbnailUrl) URL.revokeObjectURL(item.thumbnailUrl);
      return { items: s.items.filter((i) => i.id !== id) };
    });
  },

  clear() {
    get().cancelAll();
    for (const item of get().items) if (item.thumbnailUrl) URL.revokeObjectURL(item.thumbnailUrl);
    set({ items: [], overall: 0 });
  },

  update(id, patch) {
    set((s) => ({ items: s.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) }));
  },

  reorder(from, to) {
    set((s) => {
      const items = [...s.items];
      const [moved] = items.splice(from, 1);
      if (!moved) return {};
      items.splice(to, 0, moved);
      return { items };
    });
  },

  cancel(id) {
    controllers.get(id)?.abort();
    controllers.delete(id);
    const item = get().items.find((i) => i.id === id);
    if (item && (item.status === 'processing' || item.status === 'queued')) {
      get().update(id, { status: 'cancelled', progress: 0 });
    }
  },

  cancelAll() {
    for (const item of get().items) get().cancel(item.id);
  },

  retry(id) {
    set((s) => ({
      items: s.items.map((i) =>
        (id ? i.id === id : i.status === 'error' || i.status === 'cancelled')
          ? { ...i, status: 'queued', progress: 0, error: undefined, output: undefined }
          : i,
      ),
    }));
  },

  async run(engine, options, namePattern) {
    const state = get();
    if (state.running) return;
    const pending = state.items.filter((i) => i.status === 'queued');
    if (!pending.length) return;
    set({ running: true, overall: 0 });

    const total = pending.length;
    let finished = 0;
    const updateOverall = () => {
      const items = get().items;
      const sum = pending.reduce((acc, p) => {
        const cur = items.find((i) => i.id === p.id);
        if (!cur) return acc;
        return acc + (cur.status === 'done' ? 100 : cur.status === 'processing' ? cur.progress : 0);
      }, 0);
      set({ overall: Math.round(sum / total) });
    };

    if (engine.processBatch) {
      const controller = new AbortController();
      for (const item of pending) {
        controllers.set(item.id, controller);
        get().update(item.id, { status: 'processing', progress: 0, error: undefined });
      }
      try {
        const output = await engine.processBatch(pending, options, {
          signal: controller.signal,
          index: 1,
          namePattern,
          onProgress: (p) => {
            const v = Math.max(0, Math.min(100, Math.round(p)));
            for (const item of pending) get().update(item.id, { progress: v });
            set({ overall: v });
          },
        });
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        const first = pending[0]!;
        // {name} is the engine's proposed base name (which defaults to the input's).
        const proposed = splitName(output.name);
        const base = proposed.base || splitName(first.name).base;
        const ext = proposed.ext || 'pdf';
        const name = renderFilename(namePattern, { name: base, ext, width: output.width, height: output.height, index: 1 });
        pending.forEach((item, i) => {
          get().update(item.id, { status: 'done', progress: 100, output: i === 0 ? { ...output, name } : undefined });
        });
        set({ running: false, overall: 100 });
      } catch (err) {
        const aborted = err instanceof DOMException && err.name === 'AbortError';
        const message = err instanceof Error ? err.message : String(err);
        for (const item of pending) {
          get().update(item.id, aborted ? { status: 'cancelled', progress: 0 } : { status: 'error', error: message, progress: 0 });
        }
        set({ running: false, overall: 0 });
      } finally {
        for (const item of pending) controllers.delete(item.id);
      }
      return;
    }

    const outputNames: string[] = [];
    const concurrency = Math.min(workerConcurrency(), total);
    let cursor = 0;

    const worker = async () => {
      while (cursor < pending.length) {
        const index = cursor++;
        const item = pending[index]!;
        // Item may have been removed or cancelled before its turn.
        const current = get().items.find((i) => i.id === item.id);
        if (!current || current.status !== 'queued') continue;

        const controller = new AbortController();
        controllers.set(item.id, controller);
        get().update(item.id, { status: 'processing', progress: 0, error: undefined });
        try {
          const output: ProcessOutput = await engine.process(current, options, {
            signal: controller.signal,
            index: index + 1,
            namePattern,
            onProgress: (p) => {
              get().update(item.id, { progress: Math.max(0, Math.min(100, Math.round(p))) });
              updateOverall();
            },
          });
          if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
          const proposed = splitName(output.name);
          const base = proposed.base || splitName(current.name).base;
          const ext = proposed.ext || splitName(current.name).ext;
          const name = renderFilename(namePattern, {
            name: base,
            ext,
            width: output.width,
            height: output.height,
            index: index + 1,
          });
          outputNames.push(name);
          get().update(item.id, { status: 'done', progress: 100, output: { ...output, name } });
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            get().update(item.id, { status: 'cancelled', progress: 0 });
          } else {
            const message = err instanceof Error ? err.message : String(err);
            get().update(item.id, { status: 'error', error: message, progress: 0 });
          }
        } finally {
          controllers.delete(item.id);
          finished++;
          updateOverall();
        }
      }
    };

    await Promise.all(Array.from({ length: concurrency }, worker));

    // De-duplicate output names across the batch (e.g. identical inputs).
    const done = get().items.filter((i) => i.status === 'done' && i.output);
    const unique = dedupeNames(done.map((i) => i.output!.name));
    done.forEach((item, i) => {
      if (item.output && item.output.name !== unique[i]) {
        get().update(item.id, { output: { ...item.output, name: unique[i]! } });
      }
    });

    set({ running: false, overall: finished === total ? 100 : get().overall });
  },
}));

/** Selector helpers */
export const selectDone = (s: QueueState) => s.items.filter((i) => i.status === 'done' && i.output);
export const selectQueued = (s: QueueState) => s.items.filter((i) => i.status === 'queued');
export const selectFailed = (s: QueueState) => s.items.filter((i) => i.status === 'error' || i.status === 'cancelled');
