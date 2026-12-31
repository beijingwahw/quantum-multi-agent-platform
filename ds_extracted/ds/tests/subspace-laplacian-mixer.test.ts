import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubspaceModel,
  SubspaceState,
  qaoaSolveSubspace,
  annealSolveSubspace,
  annealSolveSubspaceAsync,
  serialAnnealEvolve,
} from '../src/core/subspace-optimizer.js';
import { isValidAssignment, type AssignmentProblem } from '../src/core/quantum-optimizer.js';
import {
  parallelAnnealEvolve,
  parallelAnnealEvolveAsync,
  workerSource,
  verifyWorkerSourceIntegrity,
} from '../src/core/subspace-parallel.js';
import { applyFiberLaplacianRunsKernel } from '../src/core/fiber-kernel.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
const p: AssignmentProblem = {
  taskIds: ['x', 'y'],
  agentIds: ['a', 'b', 'c'],
  weights: [
    [1, 3, 0],
    [6, 0, 4],
  ],
  ineligible: [
    [false, false, true],
    [false, true, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 1,
  penaltyCapacity: 1,
};
function denseSeries(matrix: number[][], re: number[], im: number[], beta: number) {
  const r = [...re],
    i = [...im];
  let tr = [...re],
    ti = [...im];
  for (let k = 1; k <= 40; k++) {
    const nr = matrix.map((row) => (row.reduce((s, a, j) => s + a * ti[j]!, 0) * beta) / k);
    const ni = matrix.map((row) => (-row.reduce((s, a, j) => s + a * tr[j]!, 0) * beta) / k);
    tr = nr;
    ti = ni;
    for (let j = 0; j < r.length; j++) {
      r[j]! += tr[j]!;
      i[j]! += ti[j]!;
    }
  }
  return { r, i };
}
test('Laplacian local exponential matches an independent dense matrix series and fixes uniform exactly within roundoff', () => {
  const m = buildSubspaceModel(p, { mixerHamiltonian: 'laplacian' })!;
  const s = new SubspaceState(m.dimension);
  s.re.set([0.3, -0.2, 0.5]);
  s.im.set([0.1, 0.4, -0.2]);
  const initialRe = [...s.re],
    initialIm = [...s.im];
  const dense = [
    [
      [1, 0, -1],
      [0, 0, 0],
      [-1, 0, 1],
    ],
    [
      [0, 0, 0],
      [0, 1, -1],
      [0, -1, 1],
    ],
  ];
  let reference = { r: initialRe, i: initialIm };
  for (let g = 0; g < dense.length; g++) {
    reference = denseSeries(dense[g]!, reference.r, reference.i, 0.37);
    s.applyFiberLaplacian(m.mixers[g]!, 0.37);
  }
  assert.ok([...s.re].every((v, j) => Math.abs(v - reference.r[j]!) < 1e-13));
  assert.ok([...s.im].every((v, j) => Math.abs(v - reference.i[j]!) < 1e-13));
  for (let g = dense.length - 1; g >= 0; g--) s.applyFiberLaplacian(m.mixers[g]!, -0.37);
  assert.ok([...s.re].every((v, j) => Math.abs(v - initialRe[j]!) < 1e-13));
  assert.ok([...s.im].every((v, j) => Math.abs(v - initialIm[j]!) < 1e-13));
  s.setUniform();
  const uniform = [...s.re];
  for (const group of m.mixers) s.applyFiberLaplacian(group, 0.81);
  assert.ok([...s.re].every((v, j) => Math.abs(v - uniform[j]!) < 1e-14));
  assert.ok([...s.im].every((v) => Math.abs(v) < 1e-14));
  const adjacency = new SubspaceState(3);
  adjacency.setUniform();
  adjacency.applyFiberMixer(m.mixers[0]!, 0.81);
  assert.ok(Math.abs(adjacency.im[0]! - adjacency.im[1]!) > 0.1);
});
test('layer/multi QAOA and sync/async annealing report the declared mixer without losing feasibility', async () => {
  const m = buildSubspaceModel(p, {
    objectivePrecision: 'exact-centered',
    mixerHamiltonian: 'laplacian',
  })!;
  const opts = { layers: 2, seed: 12, shots: 128, anneal: { tau: 2, steps: 4 } };
  const layer = qaoaSolveSubspace(m, opts),
    multi = qaoaSolveSubspace(m, { ...opts, angleMode: 'multi' }),
    sync = annealSolveSubspace(m, opts),
    asyncRun = await annealSolveSubspaceAsync(m, opts);
  for (const solution of [layer, multi, sync, asyncRun]) {
    assert.equal(solution.mixerHamiltonian, 'laplacian');
    assert.ok(isValidAssignment(p, solution.assignment));
    assert.ok(Math.abs(solution.validMass - 1) < 1e-10);
  }
  assert.ok(multi.expectation <= layer.expectation + 1e-10);
  assert.deepEqual(sync, asyncRun);
});
function scheduler(cap: number) {
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-qaoa',
      quantum: {
        subspaceMixerHamiltonian: 'laplacian',
        subspaceCap: cap,
        layers: 1,
        seed: 7,
        shots: 64,
      },
    },
  });
  for (const id of ['a', 'b'])
    s.registerAgent({
      id,
      name: id,
      type: 'developer',
      capabilities: ['js'],
      state: 'idle',
      load: 0,
      position: { x: 0, y: 0, z: 0 },
      quantumEntanglement: [],
      lastHeartbeat: new Date(),
    });
  s.submitTask({
    name: 't',
    type: 'batch',
    priority: 'high',
    requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
    dependencies: [],
    estimatedDuration: 100,
    actualDuration: 0,
    status: 'pending',
  });
  return s;
}
test('scheduler propagates explicit Laplacian mode to direct and batch paths; infeasible admission cannot replace it with adjacency', async () => {
  const s = scheduler(10);
  try {
    const r = await s.scheduleBatchQuantumAsync();
    assert.equal(r.assigned, 1);
    assert.equal(r.representation, 'subspace');
    assert.equal(r.solutions[0]?.subspaceMixerHamiltonian, 'laplacian');
  } finally {
    s.shutdown();
  }
  const direct = scheduler(10);
  try {
    assert.match(
      direct.scheduleTask(direct.getTasks()[0]!.id)?.reasoning ?? '',
      /laplacian subspace/,
    );
  } finally {
    direct.shutdown();
  }
  const limited = scheduler(1);
  try {
    assert.throws(() => limited.scheduleBatchQuantum(), /fallback disabled/);
    assert.equal(limited.getTasks()[0]?.status, 'pending');
  } finally {
    limited.shutdown();
  }
});

test('actual Worker sync and async Laplacian propagation matches serial amplitudes bit-for-bit', async () => {
  const large: AssignmentProblem = {
    taskIds: Array.from({ length: 7 }, (_, i) => `t${i}`),
    agentIds: Array.from({ length: 10 }, (_, i) => `a${i}`),
    weights: Array.from({ length: 7 }, (_, i) =>
      Array.from({ length: 10 }, (_, j) => (((i + 3) * (j + 1)) % 17) / 17),
    ),
    ineligible: Array.from({ length: 7 }, () => Array(10).fill(false) as boolean[]),
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const m = buildSubspaceModel(large, { mixerHamiltonian: 'laplacian' })!;
  assert.equal(m.dimension, 604800);
  assert.equal(
    verifyWorkerSourceIntegrity(workerSource(), [
      { name: 'applyFiberLaplacianRunsKernel', fn: applyFiberLaplacianRunsKernel },
    ]).ok,
    true,
  );
  const serial = serialAnnealEvolve(m, m.energies, 2, 3),
    parallel = parallelAnnealEvolve(m, m.energies, 2, 3),
    pending = parallelAnnealEvolveAsync(m, m.energies, 2, 3);
  // Actual SAB worker dispatch must not observe caller mutation after the
  // synchronous admission/snapshot boundary.
  m.mixers[0]!.order.fill(0);
  m.energies.fill(1000);
  const asyncRun = await pending;
  assert.ok(parallel && asyncRun);
  assert.deepEqual(parallel.re, serial.re);
  assert.deepEqual(parallel.im, serial.im);
  assert.deepEqual(asyncRun.re, serial.re);
  assert.deepEqual(asyncRun.im, serial.im);
});

test('nonbinary clique Laplacian exponential applies the k-dependent phase, not a normalized two-state surrogate', () => {
  const q: AssignmentProblem = {
    taskIds: ['t'],
    agentIds: ['a', 'b', 'c', 'd'],
    weights: [[1, 2, 3, 4]],
    ineligible: [[false, false, false, false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  };
  const m = buildSubspaceModel(q, { mixerHamiltonian: 'laplacian' })!,
    s = new SubspaceState(4);
  s.re.set([0.2, 0.4, -0.3, 0.1]);
  s.im.set([-0.1, 0.2, 0.3, 0.4]);
  const L = Array.from({ length: 4 }, (_, i) =>
    Array.from({ length: 4 }, (_, j) => (i === j ? 3 : -1)),
  );
  const ref = denseSeries(L, [...s.re], [...s.im], 0.52);
  s.applyFiberLaplacian(m.mixers[0]!, 0.52);
  assert.ok([...s.re].every((v, j) => Math.abs(v - ref.r[j]!) < 1e-13));
  assert.ok([...s.im].every((v, j) => Math.abs(v - ref.i[j]!) < 1e-13));
});
