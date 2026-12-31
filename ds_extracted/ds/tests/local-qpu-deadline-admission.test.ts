import { buildSubspaceModelOwned } from '../src/core/subspace-optimizer.js';
import { buildFiberGroupKernel } from '../src/core/fiber-kernel.js';
import { parallelBuildFiberGroups } from '../src/core/subspace-parallel.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LocalQuantumBackend } from '../src/core/qpu/quantum-backend.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';

const small: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[1, 2]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 4,
  penaltyCapacity: 4,
};
test('direct local simulated backend refuses invalid timeout instead of silently computing', async () => {
  const backend = new LocalQuantumBackend({ tau: 1, steps: 2 });
  for (const timeoutMs of [0, -1, NaN, 1.5, 2147483648])
    await assert.rejects(backend.solveProblem(small, { timeoutMs, numReads: 1 }), /elapsed budget/);
  const ok = await backend.solveProblem(small, { timeoutMs: 10000, numReads: 1 });
  assert.equal(ok.shotReadoutEvidence?.totalReads, 1);
});
test('elapsed budget includes synchronous build and refuses an already-expired evolution using a monotonic clock seam', async () => {
  const values = [0, 0, 5];
  const backend = new LocalQuantumBackend({ tau: 1, steps: 2 }, () => values.shift() ?? 5);
  await assert.rejects(backend.solveProblem(small, { timeoutMs: 5, numReads: 1 }), /timed out/);
});
test('long asynchronous evolution cooperatively rejects a direct local timeout rather than returning a late sample', async () => {
  const backend = new LocalQuantumBackend({ tau: 2, steps: 200000 });
  // A small feasible basis keeps build cheap so the elapsed deadline is
  // observed during repeated serial-yield evolution, without hardware access.
  await assert.rejects(backend.solveProblem(small, { timeoutMs: 10, numReads: 1 }), /timed out/);
});

test('cooperative model and serial fiber construction stop at a supplied monotonic work checkpoint', () => {
  let checks = 0;
  const many: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: Array.from({ length: 4096 }, (_, i) => 'a' + i),
    weights: [Array.from({ length: 4096 }, (_, i) => i % 13)],
    ineligible: [new Array<boolean>(4096).fill(false)],
    couplings: new Map(),
    penaltyOneHot: 20,
    penaltyCapacity: 20,
  };
  assert.throws(
    () =>
      buildSubspaceModelOwned(many, {}, () => {
        if (++checks >= 5) throw new Error('build budget expired');
        return 100;
      }),
    /build budget expired/,
  );
  const normal = buildSubspaceModelOwned(small),
    checked = buildSubspaceModelOwned(small, {}, () => 100);
  assert.deepEqual(checked, normal);
  const keys = Float64Array.from({ length: 4096 }, (_, i) => i),
    order = new Int32Array(4096),
    runs = new Int32Array(4096);
  let fiberChecks = 0;
  assert.throws(
    () =>
      buildFiberGroupKernel(
        1,
        4096,
        new Uint8Array(4096),
        keys,
        new Int32Array([0]),
        4096,
        order,
        runs,
        () => {
          if (++fiberChecks >= 2) throw new Error('fiber checkpoint expired');
        },
      ),
    /fiber checkpoint expired/,
  );
});
test('caller budget expiration during parallel build releases workers and does not poison future builds', () => {
  const n = 513,
    dimension = n * (n - 1),
    sortedKeys = new Float64Array(new SharedArrayBuffer(dimension * 8));
  let index = 0;
  for (let a = 0; a < n; a++)
    for (let b = 0; b < n; b++) if (a !== b) sortedKeys[index++] = a * n + b;
  const params = {
    m: 2,
    n,
    dimension,
    sortedKeys,
    ineligible: new Uint8Array(new SharedArrayBuffer(2 * n)),
    varies: [[0], [1]],
  };
  const before = process.env.QUANTUM_DISABLE_PARALLEL;
  delete process.env.QUANTUM_DISABLE_PARALLEL;
  try {
    let checks = 0;
    assert.throws(
      () =>
        parallelBuildFiberGroups(params, undefined, () => {
          if (++checks >= 5) throw new Error('caller budget expired');
          return 10000;
        }),
      /caller budget expired/,
    );
    const built = parallelBuildFiberGroups(params);
    assert.ok(built, 'caller deadline must not poison the parallel implementation');
    assert.equal(built[0]?.order.length, dimension);
  } finally {
    if (before === undefined) delete process.env.QUANTUM_DISABLE_PARALLEL;
    else process.env.QUANTUM_DISABLE_PARALLEL = before;
  }
});
