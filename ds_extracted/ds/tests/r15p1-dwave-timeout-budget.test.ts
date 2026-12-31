/**
 * R15-P1: POST and polling share one elapsed budget. A real-time assertion
 * cannot distinguish an elapsed-budget reset from a delayed event loop.
 * Use the actual injectable monotonic deadline seam and observe transport
 * calls before and after a deterministic clock advance.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DWaveBackend } from '../src/core/qpu/dwave-backend.js';
import { BackendError } from '../src/utils/errors.js';

const ENDPOINT = 'https://cloud.dwavesys.com/sapi/v2';
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const response = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

describe('R15-P1 · DWave 超时预算单份口径（POST 与轮询共享）', () => {
  it('POST 消耗 350ms＋总预算 800ms：剩余 450ms 不得开启 500ms 轮询', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
    const methods: string[] = [];
    const backend = new DWaveBackend(
      {
        token: 't',
        endpoint: ENDPOINT,
        fetch: async (input, init) => {
          const method = init?.method ?? 'GET';
          methods.push(method);
          if (method === 'POST') {
            t.mock.timers.tick(350);
            return response({ id: 'prob-t', status: 'PENDING' });
          }
          assert.ok((input instanceof Request ? input.url : String(input)).includes('prob-t'));
          if (method === 'DELETE') return new Response(null, { status: 404 });
          // A reset-after-POST mutant reaches this successful but too-late
          // response. Return a valid result so the negative control drains.
          return response({
            id: 'prob-t',
            status: 'COMPLETED',
            answer: { solutions: [[1, 1]], energies: [0] },
          });
        },
      },
      () => Date.now(),
    );
    let failure: unknown;
    let completed = false;
    const pending = backend.solveIsing([0, 0], new Map(), 2, { numReads: 1, timeoutMs: 800 }).then(
      () => {
        completed = true;
      },
      (e: unknown) => {
        failure = e;
      },
    );
    await settle();
    const beforeTimer = [...methods];
    const failedBeforeTimer = failure instanceof BackendError;
    // Drain also the historical reset mutant. The old deadline permits a
    // full poll interval; the corrected implementation already cancelled.
    t.mock.timers.tick(500);
    await settle();
    await pending;
    assert.ok(
      failedBeforeTimer,
      'shared budget must reject before opening another throttle interval',
    );
    assert.match(String(failure), /timed out/);
    assert.equal(completed, false);
    assert.deepEqual(beforeTimer, ['POST', 'DELETE']);
    assert.deepEqual(methods, ['POST', 'DELETE']);
  });

  it('POST 自身挂死：传输收到精确预算的原生 AbortSignal，真实 abort 终止 POST', async (t) => {
    const timeoutMs = 250;
    // Verify the actual requested timeout independently from OS scheduling.
    const nativeTimeout = AbortSignal.timeout;
    const durations: number[] = [];
    t.mock.method(AbortSignal, 'timeout', (ms: number) => {
      durations.push(ms);
      return nativeTimeout(ms);
    });
    let observedAbort = false;
    const fetchImpl = (async (_input: string | URL | Request, init?: RequestInit) => {
      const signal = init?.signal;
      assert.ok(signal);
      await new Promise<never>((_resolve, reject) => {
        // Native timeout is unref'd. Keep a finite ref sentinel; if no
        // native abort occurs, no success can be manufactured.
        const sentinel = setTimeout(() => {}, 2 * timeoutMs);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(sentinel);
            observedAbort = signal.aborted && signal.reason?.name === 'TimeoutError';
            reject(new Error('This operation was aborted'));
          },
          { once: true },
        );
      });
    }) as unknown as typeof fetch;
    const backend = new DWaveBackend({ token: 't', endpoint: ENDPOINT, fetch: fetchImpl }, () => 0);
    await assert.rejects(
      () => backend.solveIsing([0, 0], new Map(), 2, { numReads: 1, timeoutMs }),
      (err: unknown) =>
        err instanceof BackendError && err.message.includes('DWave POST problems/ failed'),
    );
    assert.deepEqual(durations, [timeoutMs]);
    assert.equal(observedAbort, true);
  });
});
