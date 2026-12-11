/*
  Small lazy pool of Vite module workers for Monte Carlo batches.
  Splits runIndices deterministically across up to 4 workers and reassembles
  results in the caller's exact index order. Falls back to chunked local
  execution if Web Workers cannot be constructed.
*/
import { runSpecSync, type Executor, type RunSpec } from '../model/optimize';
import type { WorldSummary } from '../model/types';
import type { WorkerRequest, WorkerResponse } from './mc.worker';

type PendingJob = {
  resolve: (results: WorldSummary[]) => void;
  reject: (err: Error) => void;
};

export type WorkerPool = {
  readonly size: number;
  exec: Executor;
  dispose: () => void;
};

export function createWorkerPool(maxWorkers = 4): WorkerPool {
  const workers: Worker[] = [];
  const pending = new Map<number, PendingJob>();
  let nextId = 1;
  let disposed = false;
  let workerFailed = typeof Worker === 'undefined';
  let rr = 0;

  const targetSize = (() => {
    if (workerFailed) return 0;
    const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 2;
    return Math.max(1, Math.min(maxWorkers, cores > 2 ? cores - 1 : 1));
  })();

  function ensureWorkers(): Worker[] {
    if (disposed || workerFailed) return [];
    if (workers.length > 0) return workers;
    try {
      for (let i = 0; i < targetSize; i++) {
        const w = new Worker(new URL('./mc.worker.ts', import.meta.url), { type: 'module' });
        w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
          const msg = ev.data;
          const job = pending.get(msg.id);
          if (!job) return;
          pending.delete(msg.id);
          if (msg.ok) job.resolve(msg.results);
          else job.reject(new Error(msg.error));
        };
        w.onerror = () => {
          workerFailed = true;
          for (const [id, job] of pending) {
            pending.delete(id);
            job.reject(new Error('worker_error'));
          }
          while (workers.length > 0) workers.pop()?.terminate();
        };
        workers.push(w);
      }
    } catch {
      workerFailed = true;
      while (workers.length > 0) workers.pop()?.terminate();
    }
    return workers;
  }

  function dispatch(worker: Worker, spec: RunSpec): Promise<WorldSummary[]> {
    const id = nextId++;
    const req: WorkerRequest = { id, spec };
    return new Promise<WorldSummary[]>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      worker.postMessage(req);
    });
  }

  const exec: Executor = async (spec) => {
    if (spec.runIndices.length === 0) return [];
    const pool = ensureWorkers();
    if (pool.length === 0 || spec.runIndices.length < 8) {
      if (pool.length === 1) {
        try {
          return await dispatch(pool[0]!, spec);
        } catch {
          return runSpecSync(spec);
        }
      }
      return runSpecSync(spec);
    }

    const shardCount = Math.min(pool.length, Math.ceil(spec.runIndices.length / 10));
    const shards: number[][] = Array.from({ length: shardCount }, () => []);
    for (let i = 0; i < spec.runIndices.length; i++) {
      shards[i % shardCount]!.push(spec.runIndices[i]!);
    }
    try {
      const outputs = await Promise.all(
        shards.map((indices) => {
          const worker = pool[rr++ % pool.length]!;
          return dispatch(worker, { ...spec, runIndices: indices });
        }),
      );
      const merged = new Array<WorldSummary>(spec.runIndices.length);
      for (let s = 0; s < shardCount; s++) {
        const res = outputs[s]!;
        for (let k = 0; k < res.length; k++) {
          merged[k * shardCount + s] = res[k]!;
        }
      }
      return merged;
    } catch {
      return runSpecSync(spec);
    }
  };

  function dispose(): void {
    disposed = true;
    for (const [id, job] of pending) {
      pending.delete(id);
      job.reject(new Error('pool_disposed'));
    }
    while (workers.length > 0) workers.pop()?.terminate();
  }

  return {
    get size() {
      return workerFailed ? 0 : targetSize;
    },
    exec,
    dispose,
  };
}
