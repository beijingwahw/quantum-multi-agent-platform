import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubspaceModel,
  buildSubspaceModelOwned,
  SubspaceState,
  qaoaSolveSubspace,
  annealSolveSubspaceAsync,
  serialAnnealEvolve,
} from '../src/core/subspace-optimizer.js';
import { parallelAnnealEvolve } from '../src/core/subspace-parallel.js';
import { diagnoseFeasibleFiberConnectivity as connectivity } from '../src/core/feasible-fiber-connectivity.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
function problem(
  m: number,
  n: number,
  eligible: (t: number, a: number) => boolean,
): AssignmentProblem {
  return {
    taskIds: Array.from({ length: m }, (_, i) => 't' + i),
    agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
    weights: Array.from({ length: m }, (_, t) =>
      Array.from({ length: n }, (_, a) => (t * 5 + a * 7) % 13),
    ),
    ineligible: Array.from({ length: m }, (_, t) =>
      Array.from({ length: n }, (_, a) => !eligible(t, a)),
    ),
    couplings: new Map(),
    penaltyOneHot: 100,
    penaltyCapacity: 100,
  };
}
const sparse = () => {
  const p = problem(12, 100, (t, a) => (t < 2 ? a < 2 : a === t));
  p.weights[0]![0] = 0;
  p.weights[0]![1] = 1;
  p.weights[1]![0] = 0;
  p.weights[1]![1] = 0;
  return p;
};
test('exact sparse basis can have two isolated states in legacy move-only graph; explicit legal swap connects them', () => {
  const p = sparse(),
    legacy = buildSubspaceModel(p, { dimensionCap: 2 }),
    combined = buildSubspaceModel(p, { dimensionCap: 2, mixerTopology: 'move-and-swap' });
  assert.ok(legacy && combined);
  assert.equal(legacy.dimension, 2);
  assert.deepEqual([...legacy.assignmentAt], [...combined.assignmentAt]);
  assert.deepEqual(connectivity(legacy).componentSizes, [1, 1]);
  assert.equal(connectivity(legacy).edgeMultiplicity, '0');
  assert.deepEqual(connectivity(combined).componentSizes, [2]);
  assert.equal(connectivity(combined).edgeMultiplicity, '1');
  const sampled = qaoaSolveSubspace(legacy, { layers: 1, shots: 16, seed: 7 });
  assert.ok(Math.abs(sampled.probability - 0.5) < 1e-12);
  assert.equal(sampled.shotReadoutEvidence?.totalReads, 16);
  const phase = new Float64Array([0, 1]),
    a = new SubspaceState(2),
    b = new SubspaceState(2);
  a.setUniform();
  b.setUniform();
  a.applyCostPhase(Math.PI / 2, phase);
  b.applyCostPhase(Math.PI / 2, phase);
  for (const g of legacy.mixers) a.applyFiberMixer(g, Math.PI / 4);
  for (const g of combined.mixers) b.applyFiberMixer(g, Math.PI / 4);
  assert.ok(a.probabilities().every((x) => Math.abs(x - 0.5) < 1e-12));
  assert.ok(Math.abs(b.probabilities()[0]! - b.probabilities()[1]!) > 0.999999);
  assert.equal(
    buildSubspaceModel(p, {
      dimensionCap: 2,
      mixerTopology: 'move-and-swap',
      maxRectangularSwapWork: 1,
    }),
    null,
  );
});
test('occupied-pair swaps are not arbitrary two-task moves and do not guarantee connectivity', () => {
  const p = problem(3, 4, (t, a) => a === t || a === (t + 1) % 3);
  const x = buildSubspaceModel(p, { mixerTopology: 'move-and-swap' });
  assert.ok(x);
  assert.equal(x.dimension, 2);
  assert.deepEqual(connectivity(x).componentSizes, [1, 1]);
  const broad = buildSubspaceModel(
    problem(2, 4, () => true),
    { mixerTopology: 'move-and-swap' },
  );
  assert.ok(broad);
  assert.equal(broad.dimension, 12);
  const g = broad.mixers.find((g) => g.label === 'rectswap-t0t1');
  assert.ok(g);
  assert.equal(g.runs.length, 12);
  for (let i = 0; i < g.runs.length; i += 2) {
    const start: number = g.runs[i]!,
      end: number = g.runs[i + 1]!;
    assert.equal(end - start, 2);
    const a: number = g.order[start]!,
      b: number = g.order[start + 1]!;
    assert.equal(broad.assignmentAt[a * 2], broad.assignmentAt[b * 2 + 1]);
    assert.equal(broad.assignmentAt[a * 2 + 1], broad.assignmentAt[b * 2]);
  }
});
test('canonical cloned async model preserves opted-in topology provenance', async () => {
  const p = sparse(),
    x = buildSubspaceModel(p, { dimensionCap: 2, mixerTopology: 'move-and-swap' });
  assert.ok(x);
  const r = await annealSolveSubspaceAsync(structuredClone(x), {
    anneal: { tau: 1, steps: 2 },
    shots: 8,
    seed: 1,
  });
  assert.equal(r.mixerTopology, 'move-and-swap');
  assert.ok(r.modelProvenanceDigest);
});
test('production scheduler honors explicit rectangular swaps and reports topology', () => {
  const s = new QuantumScheduler({
    scheduling: {
      autoSchedule: false,
      quantumAlgorithm: 'quantum-qaoa',
      quantum: {
        subspaceCap: 2,
        subspaceMixerTopology: 'move-and-swap',
        layers: 1,
        shots: 16,
        seed: 4,
      },
    },
  });
  try {
    for (let a = 0; a < 3; a++)
      s.registerAgent({
        id: 'a' + a,
        name: 'a' + a,
        type: 'developer',
        capabilities: a < 2 ? ['pair'] : ['unused'],
        state: 'idle',
        load: 0,
        position: { x: 0, y: 0, z: 0 },
        quantumEntanglement: [],
        lastHeartbeat: new Date(),
      });
    for (let t = 0; t < 2; t++)
      s.submitTask({
        name: 't' + t,
        type: 'batch',
        priority: 'high',
        requirements: [{ type: 'capability', name: 'pair', value: null, weight: 1 }],
        dependencies: [],
        estimatedDuration: 100,
        actualDuration: 0,
        status: 'pending',
      });
    const r = s.scheduleBatchQuantum();
    assert.equal(r.assigned, 2);
    assert.equal(r.subspace?.dimension, 2);
    assert.equal(r.solutions[0]?.subspaceMixerTopology, 'move-and-swap');
  } finally {
    s.shutdown();
  }
});
test('actual worker evolution with appended rectangular pair fibers is bit-identical to serial evolution', () => {
  const n = 730,
    p = problem(2, n, () => true);
  const model = buildSubspaceModelOwned(p, {
    mixerTopology: 'move-and-swap',
    maxRectangularSwapWork: 20_000_000,
  });
  assert.ok(model);
  assert.ok(model.dimension >= 1 << 19);
  assert.equal(model.mixers.length, 3);
  const energies = Float64Array.from(model.energies, (x) => x / 100),
    serial = serialAnnealEvolve(model, energies, 1, 2);
  const parallel = parallelAnnealEvolve(model, energies, 1, 2);
  assert.ok(parallel);
  assert.deepEqual(parallel.re, serial.re);
  assert.deepEqual(parallel.im, serial.im);
});
