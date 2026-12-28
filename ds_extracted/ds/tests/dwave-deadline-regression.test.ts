import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DWaveBackend } from '../src/core/qpu/dwave-backend.js';
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
const response = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });
test('rate-limit backoff cannot start a retry after the absolute deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let polls = 0,
    cancelled = 0;
  const backend = new DWaveBackend(
    {
      token: 'synthetic',
      fetch: async (_input, init) => {
        if (init?.method === 'POST') return response({ id: 'p', status: 'PENDING' });
        if (init?.method === 'DELETE') {
          cancelled++;
          return response({});
        }
        polls++;
        return response({}, 429, { 'retry-after': '1' });
      },
    },
    () => Date.now(),
  );
  const pending = backend.solveIsing([0, 0], new Map(), 2, { timeoutMs: 1300, numReads: 1 });
  const rejection = assert.rejects(pending, /timed out/i);
  await settle();
  t.mock.timers.tick(500);
  await settle();
  assert.equal(polls, 1);
  t.mock.timers.tick(800);
  await settle();
  await rejection;
  assert.equal(polls, 1);
  assert.equal(cancelled, 1);
});
test('a completion response delivered beyond the deadline is not admitted', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let release: ((r: Response) => void) | undefined;
  const backend = new DWaveBackend(
    {
      token: 'synthetic',
      fetch: async (_input, init) => {
        if (init?.method === 'POST') return response({ id: 'p', status: 'PENDING' });
        if (init?.method === 'DELETE') return response({});
        return await new Promise<Response>((r) => {
          release = r;
        });
      },
    },
    () => Date.now(),
  );
  const pending = backend.solveIsing([0, 0], new Map(), 2, { timeoutMs: 1000, numReads: 1 });
  const rejection = assert.rejects(pending, /timed out/i);
  await settle();
  t.mock.timers.tick(500);
  await settle();
  assert.ok(release);
  t.mock.timers.tick(501);
  release(
    response({
      id: 'p',
      status: 'COMPLETED',
      answer: { solutions: [[1, 1]], energies: [0], num_occurrences: [1] },
    }),
  );
  await settle();
  await rejection;
});

test('a transient failure with time remaining may retry, but malformed execution budgets do not submit', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let posts = 0,
    polls = 0;
  const backend = new DWaveBackend(
    {
      token: 'synthetic',
      fetch: async (_input, init) => {
        if (init?.method === 'POST') {
          posts++;
          return response({ id: 'p', status: 'PENDING' });
        }
        if (init?.method === 'DELETE') return response({});
        polls++;
        return polls === 1
          ? response({}, 503)
          : response({
              id: 'p',
              status: 'COMPLETED',
              answer: { solutions: [[1, 1]], energies: [0], num_occurrences: [1] },
            });
      },
    },
    () => Date.now(),
  );
  await assert.rejects(backend.solveIsing([0, 0], new Map(), 2, { timeoutMs: 0 }), /timeoutMs/);
  await assert.rejects(backend.solveIsing([0, 0], new Map(), 2, { numReads: 0 }), /numReads/);
  assert.equal(posts, 0);
  const pending = backend.solveIsing([0, 0], new Map(), 2, { timeoutMs: 2000, numReads: 1 });
  await settle();
  t.mock.timers.tick(500);
  await settle();
  assert.equal(polls, 1);
  t.mock.timers.tick(500);
  await settle();
  assert.equal((await pending).occurrences[0], 1);
  assert.equal(polls, 2);
});

test('a throttle interval longer than the remaining budget refuses immediately, even before any timer advances', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const methods: string[] = [];
  const backend = new DWaveBackend(
    {
      token: 'synthetic',
      fetch: async (_input, init) => {
        const method = init?.method ?? 'GET';
        methods.push(method);
        return response({ id: 'p', status: 'PENDING' });
      },
    },
    () => Date.now(),
  );
  let failure: unknown;
  const pending = backend.solveIsing([0], new Map(), 1, { timeoutMs: 300 }).catch((e: unknown) => {
    failure = e;
  });
  await settle();
  // Capture the pre-timer state but drain either implementation to avoid hanging a red control.
  const before = [...methods];
  const failedBeforeTimer = failure !== undefined;
  t.mock.timers.tick(301);
  await pending;
  assert.ok(failedBeforeTimer);
  assert.match(String(failure), /timed out/);
  assert.deepEqual(before, ['POST', 'DELETE']);
});

test('a forward wall-clock jump does not consume the real monotonic execution budget', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const b = new DWaveBackend({
    token: 'synthetic',
    fetch: async () => {
      t.mock.timers.setTime(60_000);
      return response({
        id: 'p',
        status: 'COMPLETED',
        answer: { solutions: [[1]], energies: [0] },
      });
    },
  });
  const result = await b.solveIsing([0], new Map(), 1, { timeoutMs: 1000, numReads: 1 });
  assert.deepEqual(result.spins, [[1]]);
});
test('a wall-clock reset cannot reopen a spent monotonic budget; late identity is cancelled', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 10000 });
  let elapsed = 0;
  const methods: string[] = [];
  const b = new DWaveBackend(
    {
      token: 'synthetic',
      fetch: async (_input, init) => {
        const method = init?.method ?? 'GET';
        methods.push(method);
        if (method === 'POST') {
          elapsed = 1001;
          t.mock.timers.setTime(0);
          return response({ id: 'p', status: 'PENDING' });
        }
        return response({});
      },
    },
    () => elapsed,
  );
  await assert.rejects(
    b.solveIsing([0], new Map(), 1, { timeoutMs: 1000, numReads: 1 }),
    /timed out/,
  );
  assert.deepEqual(methods, ['POST', 'DELETE']);
});
