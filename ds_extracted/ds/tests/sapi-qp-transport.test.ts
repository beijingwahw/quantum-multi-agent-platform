import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DWaveBackend, type DWaveStructuredTarget } from '../src/core/qpu/dwave-backend.js';
import { couplingKey } from '../src/core/quantum-optimizer.js';
const target: DWaveStructuredTarget = {
  topology: {
    solverName: 'Advantage_fixture',
    graphId: 'graph-v1',
    numVariables: 32,
    orderedQubits: [30, 31, 0],
    orderedCouplers: [
      [30, 31],
      [31, 0],
    ],
  },
  logicalToPhysical: [31, 30],
};
const solver = { name: 'Advantage_fixture', version: { graph_id: 'graph-v1' } };
const answer = {
  format: 'qp',
  num_variables: 32,
  active_variables: 'HgAAAB8AAAA=',
  energies: 'AAAAAAAA8L8AAAAAAADwvw==',
  solutions: 'AMA=',
  num_occurrences: 'BgAAAAQAAAA=',
};
const respond = (x: unknown) => new Response(JSON.stringify(x));
test('explicit structured target submits official v3 array and decodes exact matched answer without claiming mock hardware', async () => {
  const requests: string[] = [];
  const b = new DWaveBackend({
    token: 'synthetic',
    structuredTarget: target,
    fetch: async (input, init) => {
      assert.ok(typeof input === 'string');
      requests.push(input);
      assert.equal(init?.method, 'POST');
      assert.equal(
        new Headers(init.headers).get('accept'),
        'application/vnd.dwave.sapi.problems+json; version=3',
      );
      assert.ok(typeof init.body === 'string');
      const raw: unknown = JSON.parse(init.body);
      assert.ok(Array.isArray(raw));
      assert.equal(raw.length, 1);
      const body = raw[0] as {
        solver: unknown;
        type: string;
        data: { format: string; lin: string; quad: string };
        params: { num_reads: number };
      };
      assert.deepEqual(body.solver, solver);
      assert.equal(body.type, 'ising');
      assert.equal(body.data.format, 'qp');
      assert.equal(body.params.num_reads, 10);
      const lin = Buffer.from(body.data.lin, 'base64');
      assert.equal(lin.readDoubleLE(0), -0.5);
      assert.equal(lin.readDoubleLE(8), 0.5);
      assert.ok(Number.isNaN(lin.readDoubleLE(16)));
      assert.equal(Buffer.from(body.data.quad, 'base64').readDoubleLE(0), -1);
      return respond([{ id: 'ours', status: 'COMPLETED', type: 'ising', solver, answer }]);
    },
  });
  assert.equal(b.wireProtocol, 'sapi-qp-v3');
  assert.equal(b.realHardware, false);
  const r = await b.solveIsing([0.5, -0.5], new Map([[couplingKey(0, 1, 2), -1]]), 2, {
    numReads: 10,
  });
  assert.deepEqual(r.spins, [
    [-1, -1],
    [1, 1],
  ]);
  assert.deepEqual(r.occurrences, [6, 4]);
  assert.equal(r.realHardware, false);
  assert.equal(requests.length, 1);
});
test('wrong solver graph and logical dimensions cannot be accepted or submitted', async () => {
  let calls = 0;
  const b = new DWaveBackend({
    token: 'synthetic',
    structuredTarget: target,
    fetch: async () => {
      calls++;
      return respond([
        {
          id: 'ours',
          status: 'COMPLETED',
          type: 'ising',
          solver: { ...solver, version: { graph_id: 'stale' } },
          answer,
        },
      ]);
    },
  });
  await assert.rejects(b.solveIsing([0], new Map(), 1), /dimension/);
  assert.equal(calls, 0);
  await assert.rejects(b.solveIsing([0, 0], new Map(), 2), /identity mismatch/);
  assert.equal(calls, 1);
  assert.throws(
    () => new DWaveBackend({ token: 'synthetic', structuredTarget: target, solver: 'other' }),
    /identity mismatch/,
  );
});
test('polling cannot switch to another problem identity and cancellation targets only original submission', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const seen: string[] = [];
  const b = new DWaveBackend(
    {
      token: 'synthetic',
      structuredTarget: target,
      fetch: async (input, init) => {
        assert.ok(typeof input === 'string');
        const u = input;
        seen.push(`${init?.method ?? 'GET'} ${u}`);
        if (init?.method === 'POST')
          return respond([{ id: 'ours', status: 'PENDING', type: 'ising', solver }]);
        if (init?.method === 'DELETE') return respond({});
        assert.equal(
          new Headers(init?.headers).get('accept'),
          'application/vnd.dwave.sapi.problem+json; version=3',
        );
        return respond({ id: 'different', status: 'COMPLETED', type: 'ising', solver, answer });
      },
    },
    () => Date.now(),
  );
  const p = b.solveIsing([0, 0], new Map(), 2, { timeoutMs: 2000 });
  const rejection = assert.rejects(p, /identity mismatch/);
  await new Promise<void>((r) => setImmediate(r));
  t.mock.timers.tick(500);
  await new Promise<void>((r) => setImmediate(r));
  await rejection;
  assert.ok(seen.some((x) => x.startsWith('DELETE ') && x.endsWith('/ours')));
  assert.ok(!seen.some((x) => x.includes('/different')));
});

test('credential or synthetic gateway availability does not auto-promote an unverified transport', async () => {
  const legacy = new DWaveBackend({ token: 'synthetic' });
  assert.equal(legacy.isAvailable(), false);
  await assert.rejects(legacy.solveIsing([0], new Map(), 1), /requires explicit structuredTarget/);
  assert.equal(legacy.wireProtocol, 'legacy-adapter');
  assert.equal(legacy.realHardware, false);
  assert.equal(
    new DWaveBackend({
      token: 'synthetic',
      structuredTarget: target,
      endpoint: 'https://example.invalid',
    }).realHardware,
    false,
  );
  assert.equal(
    new DWaveBackend({ token: 'synthetic', structuredTarget: target }).realHardware,
    true,
  ); // declared capability, not an execution
});

test('exact declared coefficient range disables provider auto scaling and restores original energy units', async () => {
  const range = {
    graphId: 'graph-v1',
    linearRange: [-1, 1] as const,
    couplingRange: [-1, 1] as const,
    couplingSum: { kind: 'per-qubit' as const, range: [-1, 1] as const },
    maxDownscaleExponent: 8,
  };
  const logicalFields = [2, -2];
  const b = new DWaveBackend({
    token: 'synthetic',
    structuredTarget: { ...target, programmingRange: range },
    fetch: async (_input, init) => {
      assert.ok(typeof init?.body === 'string');
      const raw: unknown = JSON.parse(init.body);
      assert.ok(Array.isArray(raw));
      const body = raw[0] as {
        params: { auto_scale: boolean };
        data: { lin: string; quad: string };
      };
      assert.equal(body.params.auto_scale, false);
      const lin = Buffer.from(body.data.lin, 'base64'),
        quad = Buffer.from(body.data.quad, 'base64');
      assert.equal(lin.readDoubleLE(0), -0.5);
      assert.equal(lin.readDoubleLE(8), 0.5);
      assert.equal(quad.readDoubleLE(0), -1);
      logicalFields[0] = 100; // caller mutation cannot change submitted model evidence
      return respond([{ id: 'ours', status: 'COMPLETED', type: 'ising', solver, answer }]);
    },
  });
  const r = await b.solveIsing(logicalFields, new Map([[couplingKey(0, 1, 2), -4]]), 2, {
    numReads: 10,
  });
  assert.deepEqual(r.energies, [-4, -4]);
  assert.equal(r.programmingEvidence?.downscaleExponent, 2);
  assert.deepEqual(r.programmingEvidence?.providerReportedEnergies, [-1, -1]);
});
