import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SapiHybridBqmBackend } from '../src/core/qpu/sapi-hybrid-bqm-backend.js';
import { serializeSapiSpinBqm, planSapiBqmMultipart } from '../src/core/qpu/sapi-bqm-codec.js';
import { couplingKey } from '../src/core/quantum-optimizer.js';
const upload = '11111111-2222-3333-4444-555555555555',
  job = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  other = 'ffffffff-bbbb-cccc-dddd-eeeeeeeeeeee';
const solver = 'hybrid_binary_quadratic_model_fixture';
const array = (data: unknown[], shape: number[], data_type: string) => ({
  type: 'array',
  data,
  shape,
  data_type,
  use_bytes: false,
});
const answer = {
  format: 'bq',
  data: {
    type: 'SampleSet',
    version: { sampleset_schema: '3.2.0' },
    num_variables: 2,
    num_rows: 2,
    sample_data: array([[0], [3]], [2, 1], 'uint32'),
    sample_type: 'int8',
    sample_packed: true,
    vectors: {
      energy: array([-1, -1], [2], 'float64'),
      num_occurrences: array([2, 5], [2], 'int64'),
    },
    variable_labels: [0, 1],
    variable_type: 'SPIN',
  },
};
const reply = (x: unknown) => new Response(JSON.stringify(x));
const problem = (id = job, status = 'COMPLETED') => ({
  id,
  status,
  solver: { name: solver },
  type: 'bqm',
  answer,
});
test('actual official multipart/ref shape preserves SPIN payload and honest hybrid evidence', async () => {
  const file = serializeSapiSpinBqm({
      linear: [-0.5, 0.5],
      quadratic: [{ left: 0, right: 1, coefficient: -1 }],
    }),
    uploadPlan = planSapiBqmMultipart(file.bytes);
  const steps: string[] = [];
  const b = new SapiHybridBqmBackend({
    token: 'synthetic',
    solverName: solver,
    timeLimitSeconds: 2,
    fetch: async (input, init) => {
      assert.ok(typeof input === 'string');
      assert.equal(init?.redirect, 'error');
      const h = new Headers(init?.headers);
      assert.equal(h.get('x-auth-token'), 'synthetic');
      const path = new URL(input).pathname;
      steps.push(path);
      if (path.endsWith('/multipart')) {
        assert.ok(typeof init?.body === 'string');
        assert.deepEqual(JSON.parse(init.body), { size: file.bytes.length });
        return reply({ id: upload });
      }
      if (path.endsWith('/part/1')) {
        assert.equal(init?.method, 'PUT');
        assert.ok(init.body instanceof Uint8Array);
        assert.deepEqual(Buffer.from(init.body), file.bytes);
        assert.equal(h.get('content-md5'), uploadPlan.parts[0]!.contentMd5);
        return new Response(null, { status: 200 });
      }
      if (path.endsWith('/combine')) {
        assert.ok(typeof init?.body === 'string');
        assert.deepEqual(JSON.parse(init.body), { checksum: uploadPlan.combineChecksum });
        return new Response(null, { status: 200 });
      }
      if (path.endsWith('/status')) return reply({ status: 'UPLOAD_COMPLETED', parts: [] });
      assert.ok(path.endsWith('/problems'));
      assert.ok(typeof init?.body === 'string');
      const raw: unknown = JSON.parse(init.body);
      assert.deepEqual(raw, [
        {
          solver: { name: solver },
          type: 'bqm',
          label: 'quantum-multi-agent-scheduler',
          data: { format: 'ref', data: upload },
          params: { time_limit: 2 },
        },
      ]);
      return reply([problem()]);
    },
  });
  assert.equal(b.realHardware, false);
  const result = await b.solveIsing([-0.5, 0.5], new Map([[couplingKey(0, 1, 2), -1]]), 2, {
    timeoutMs: 5000,
  });
  assert.equal(steps.length, 5);
  assert.deepEqual(result.spins, [
    [-1, -1],
    [1, 1],
  ]);
  assert.deepEqual(result.occurrences, [2, 5]);
  assert.equal(result.realHardware, false);
  assert.equal(result.executionOrigin, 'injected-transport');
});
test('failed upload or incompatible reads never submits a hybrid job', async () => {
  let calls = 0;
  const b = new SapiHybridBqmBackend({
    token: 'synthetic',
    solverName: solver,
    timeLimitSeconds: 2,
    fetch: async (input) => {
      assert.ok(typeof input === 'string');
      calls++;
      if (input.endsWith('/multipart')) return reply({ id: upload });
      if (input.endsWith('/part/1') || input.endsWith('/combine'))
        return new Response(null, { status: 200 });
      assert.ok(input.endsWith('/status'));
      return reply({ status: 'UPLOAD_FAILED' });
    },
  });
  await assert.rejects(b.solveIsing([0], new Map(), 1, { numReads: 1 }), /not numReads/);
  assert.equal(calls, 0);
  await assert.rejects(b.solveIsing([0], new Map(), 1, { timeoutMs: 2000 }), /exceed/);
  assert.equal(calls, 0);
  await assert.rejects(
    b.solveIsing([0], new Map(), 1, { timeoutMs: 5000 }),
    /upload did not complete/,
  );
  assert.equal(calls, 4);
});
test('mismatched polling identity cancels only the submitted job, with deadline sharing', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const deletes: string[] = [];
  const b = new SapiHybridBqmBackend(
    {
      token: 'synthetic',
      solverName: solver,
      timeLimitSeconds: 1,
      fetch: async (input, init) => {
        assert.ok(typeof input === 'string');
        if (init?.method === 'DELETE') {
          deletes.push(input);
          return new Response(null, { status: 200 });
        }
        if (input.endsWith('/multipart')) return reply({ id: upload });
        if (input.endsWith('/part/1') || input.endsWith('/combine'))
          return new Response(null, { status: 200 });
        if (input.endsWith('/status')) return reply({ status: 'UPLOAD_COMPLETED' });
        if (input.endsWith('/problems')) return reply([problem(job, 'PENDING')]);
        return reply(problem(other));
      },
    },
    () => Date.now(),
  );
  const p = b.solveIsing([0, 0], new Map(), 2, { timeoutMs: 3000 }),
    failure = assert.rejects(p, /identity mismatch/);
  await new Promise<void>((r) => setImmediate(r));
  t.mock.timers.tick(500);
  await new Promise<void>((r) => setImmediate(r));
  await failure;
  assert.equal(deletes.length, 1);
  assert.ok(deletes[0]!.endsWith(job));
});

test('a late but identified pending submission is rejected and cancelled rather than orphaned', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  let release: ((r: Response) => void) | undefined;
  const deletes: string[] = [];
  const b = new SapiHybridBqmBackend(
    {
      token: 'synthetic',
      solverName: solver,
      timeLimitSeconds: 1,
      fetch: async (input, init) => {
        assert.ok(typeof input === 'string');
        if (init?.method === 'DELETE') {
          deletes.push(input);
          return new Response(null, { status: 200 });
        }
        if (input.endsWith('/multipart')) return reply({ id: upload });
        if (input.endsWith('/part/1') || input.endsWith('/combine'))
          return new Response(null, { status: 200 });
        if (input.endsWith('/status')) return reply({ status: 'UPLOAD_COMPLETED' });
        assert.ok(input.endsWith('/problems'));
        return await new Promise<Response>((r) => {
          release = r;
        });
      },
    },
    () => Date.now(),
  );
  const p = b.solveIsing([0, 0], new Map(), 2, { timeoutMs: 2000 }),
    failure = assert.rejects(p, /timed out/);
  await new Promise<void>((r) => setImmediate(r));
  assert.ok(release);
  t.mock.timers.tick(2001);
  release(reply([problem(job, 'PENDING')]));
  await failure;
  assert.ok(deletes[0]!.endsWith(job));
});

test('a late upload reply with insufficient polling budget refuses without shortening the throttle', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const methods: string[] = [];
  const b = new SapiHybridBqmBackend(
    {
      token: 'synthetic',
      solverName: solver,
      timeLimitSeconds: 1,
      fetch: async (input) => {
        assert.ok(typeof input === 'string');
        methods.push(input);
        if (input.endsWith('/multipart')) return reply({ id: upload });
        if (input.endsWith('/part/1') || input.endsWith('/combine'))
          return new Response(null, { status: 200 });
        if (input.endsWith('/status')) {
          t.mock.timers.tick(1800);
          return reply({ status: 'UPLOAD_IN_PROGRESS' });
        }
        throw new Error('unexpected request');
      },
    },
    () => Date.now(),
  );
  let failure: unknown;
  const p = b.solveIsing([0, 0], new Map(), 2, { timeoutMs: 2000 }).catch((e: unknown) => {
    failure = e;
  });
  await new Promise<void>((r) => setImmediate(r));
  const failedBeforeTimer = failure !== undefined;
  t.mock.timers.tick(201);
  await p;
  assert.ok(failedBeforeTimer);
  assert.match(String(failure), /timed out/);
  assert.equal(methods.filter((x) => x.endsWith('/status')).length, 1);
});

test('hybrid multipart budget is unaffected by a forward wall-clock jump', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] });
  const b = new SapiHybridBqmBackend({
    token: 'synthetic',
    solverName: solver,
    timeLimitSeconds: 1,
    fetch: async (input) => {
      assert.ok(typeof input === 'string');
      if (input.endsWith('/multipart')) {
        t.mock.timers.setTime(60_000);
        return reply({ id: upload });
      }
      if (input.endsWith('/part/1') || input.endsWith('/combine'))
        return new Response(null, { status: 200 });
      if (input.endsWith('/status')) return reply({ status: 'UPLOAD_COMPLETED' });
      return reply([problem()]);
    },
  });
  assert.deepEqual(
    (await b.solveIsing([0, 0], new Map(), 2, { timeoutMs: 3000 })).occurrences,
    [2, 5],
  );
});
