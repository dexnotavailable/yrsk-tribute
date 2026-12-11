/*
  Web Worker entry for running Monte Carlo simulation slices off the UI thread.
  Each worker keeps its own Population cache inside optimize.ts, so repeated
  Tornado levers and Decision Lab runs reuse the calibrated crowd.
*/
import { runSpecSync, type RunSpec } from '../model/optimize';
import type { WorldSummary } from '../model/types';

export type WorkerRequest = {
  id: number;
  spec: RunSpec;
};

export type WorkerResponse =
  | { id: number; ok: true; results: WorldSummary[] }
  | { id: number; ok: false; error: string };

const scope = self as unknown as {
  onmessage: ((ev: MessageEvent<WorkerRequest>) => void) | null;
  postMessage: (msg: WorkerResponse) => void;
};

scope.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const { id, spec } = ev.data;
  try {
    const results = runSpecSync(spec);
    scope.postMessage({ id, ok: true, results });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    scope.postMessage({ id, ok: false, error: message });
  }
};
