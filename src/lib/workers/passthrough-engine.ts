import { proxy } from 'comlink';
import type { ProcessContext, ProcessOutput, QueueItem, ToolEngine } from '@/tools/types';
import { WorkerPool, throwIfAborted } from './create';
import type { PassthroughApi } from './passthrough.worker';

export interface PassthroughOptions {
  /** Artificial delay per file in ms (used by tests to observe progress). */
  delayMs: number;
}

let pool: WorkerPool<PassthroughApi> | undefined;

function getPool() {
  pool ??= new WorkerPool<PassthroughApi>(
    () => new Worker(new URL('./passthrough.worker.ts', import.meta.url), { type: 'module' }),
    2,
  );
  return pool;
}

/** Engine that returns the input unchanged; see passthrough.worker.ts. */
export const passthroughEngine: ToolEngine<PassthroughOptions> = {
  id: 'passthrough',
  defaultOptions: { delayMs: 0 },
  async process(input: QueueItem, options: PassthroughOptions, ctx: ProcessContext): Promise<ProcessOutput> {
    throwIfAborted(ctx.signal);
    const api = getPool().get();
    if (options.delayMs > 0) {
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(resolve, options.delayMs);
        ctx.signal.addEventListener('abort', () => {
          clearTimeout(t);
          reject(new DOMException('Aborted', 'AbortError'));
        });
      });
    }
    const result = await api.process(input.file, proxy(ctx.onProgress));
    throwIfAborted(ctx.signal);
    return {
      blob: new Blob([result.bytes], { type: result.type || input.type }),
      name: input.name,
      width: input.width,
      height: input.height,
    };
  },
  dispose() {
    pool?.dispose();
    pool = undefined;
  },
};
