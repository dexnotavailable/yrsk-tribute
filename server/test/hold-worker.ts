// Runs in a worker thread with its own database connection, to race another worker for one seat.
import { workerData, parentPort } from 'node:worker_threads';
import { openDb } from '../src/db.ts';
import { createOrder } from '../src/orders.ts';
import { silentLogger } from '../src/core.ts';

const { dbPath, settings, user, seatId, tierId, now, shared } = workerData;
const db = openDb(dbPath);
const core = { db, settings, clock: { now: () => new Date(now) }, log: silentLogger };
const flag = new Int32Array(shared);
parentPort!.postMessage('ready');
Atomics.wait(flag, 0, 0); // wait for the starting gun
try {
  const order = createOrder(core, { ...user, role: 'buyer', name: null, phone: null, createdAt: now },
    { buyer: { name: 'Racer', phone: '0912345678', email: user.email }, items: [{ seatId, tierId }] });
  parentPort!.postMessage({ ok: true, code: order.code });
} catch (err: any) {
  parentPort!.postMessage({ ok: false, code: err.code ?? err.message });
} finally {
  db.close();
}
