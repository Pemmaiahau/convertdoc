import { wrap, releaseProxy, type Remote } from 'comlink';

export interface WorkerHandle<T> {
  api: Remote<T>;
  worker: Worker;
  terminate(): void;
}

/**
 * Wrap a module Worker with Comlink. Usage:
 *   const h = createWorker<EchoApi>(() => new Worker(new URL('./echo.worker.ts', import.meta.url), { type: 'module' }));
 * Passing a factory (not the Worker) keeps the `new URL(..., import.meta.url)`
 * expression statically analysable by Vite for bundling.
 */
export function createWorker<T>(factory: () => Worker): WorkerHandle<T> {
  const worker = factory();
  const api = wrap<T>(worker);
  return {
    api,
    worker,
    terminate() {
      try {
        api[releaseProxy]();
      } catch {
        /* ignore */
      }
      worker.terminate();
    },
  };
}

/**
 * Lazily create a worker and recreate it if it crashes. Engines use this so
 * that the codec worker is only spun up when the tool actually runs.
 */
export class WorkerPool<T> {
  private handles: WorkerHandle<T>[] = [];
  private next = 0;
  constructor(
    private factory: () => Worker,
    private size = 1,
  ) {}

  get(): Remote<T> {
    if (this.handles.length < this.size) {
      const h = createWorker<T>(this.factory);
      h.worker.addEventListener('error', () => this.drop(h));
      this.handles.push(h);
      return h.api;
    }
    const h = this.handles[this.next % this.handles.length]!;
    this.next++;
    return h.api;
  }

  private drop(h: WorkerHandle<T>) {
    this.handles = this.handles.filter((x) => x !== h);
    h.terminate();
  }

  dispose() {
    for (const h of this.handles) h.terminate();
    this.handles = [];
  }
}

/** Throw an AbortError if the signal has fired. */
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
}
