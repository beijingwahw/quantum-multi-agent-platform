import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { performance } from 'node:perf_hooks';
import { workerSource } from '../src/core/subspace-parallel.js';

test('a stale notify on the already executed sequence cannot replay a worker cost ticket', async () => {
  // A deliberately small protocol-level Worker: avoid machine-sized timing
  // workloads while reproducing the exact store/notify interleaving.
  const H = new Int32Array(new SharedArrayBuffer(64));
  const arr = (values: number[]) => {
    const a = new Float64Array(new SharedArrayBuffer(values.length * 8));
    a.set(values);
    return a;
  };
  const re = arr([1, 0]);
  const im = arr([0, 0]);
  const phRe = arr([1, 1]);
  const phIm = arr([0, 0]);
  const zRe = arr([0, 1]);
  const zIm = arr([1, 0]);
  const worker = new Worker(workerSource(), { eval: true });
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 1));
  const until = async (predicate: () => boolean) => {
    const end = performance.now() + 5000;
    while (!predicate()) {
      if (performance.now() >= end)
        throw new Error('worker protocol fixture did not reach barrier');
      await settle();
    }
  };
  try {
    worker.postMessage({
      type: 'init',
      header: H.buffer,
      re: re.buffer,
      im: im.buffer,
      phRe: phRe.buffer,
      phIm: phIm.buffer,
      zRe: zRe.buffer,
      zIm: zIm.buffer,
      dim: 2,
      workers: 1,
      rank: 0,
      groups: [],
    });
    await until(() => Atomics.load(H, 5) === 1);
    Atomics.store(H, 0, 2);
    Atomics.store(H, 2, 1);
    Atomics.notify(H, 2, 1);
    await until(() => Atomics.load(H, 3) === 1);
    assert.equal(re[0], 0);
    assert.equal(im[0], 1);
    // The worker must be waiting on sequence 1 again. A notify with the
    // unchanged sequence is exactly a late notification for the old ticket.
    await until(() => Atomics.notify(H, 2, 1) === 1);
    const result = Atomics.waitAsync(H, 3, 1, 100);
    if (result.async) await result.value;
    assert.equal(Atomics.load(H, 3), 1, 'a stale wake cannot complete a second copy of the ticket');
    assert.equal(re[0], 0);
    assert.equal(im[0], 1);
  } finally {
    Atomics.store(H, 0, 3);
    Atomics.store(H, 2, 2);
    Atomics.notify(H, 2, 1);
    await worker.terminate();
  }
});
