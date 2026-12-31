import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSubspaceModel,
  qaoaSolveSubspace,
  type SubspaceModel,
} from '../src/core/subspace-optimizer.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';

function problem(
  m: number,
  n: number,
  eligible: (t: number, a: number) => boolean,
): AssignmentProblem {
  const weights = Array.from({ length: m }, (_, t) =>
    Array.from({ length: n }, (_, a) => (t * 17 + a * 19) % 23),
  );
  return {
    taskIds: Array.from({ length: m }, (_, t) => 't' + t),
    agentIds: Array.from({ length: n }, (_, a) => 'a' + a),
    weights,
    ineligible: weights.map((row, t) => row.map((_, a) => !eligible(t, a))),
    couplings: new Map(),
    penaltyOneHot: 1000,
    penaltyCapacity: 1000,
  };
}
function verify(p: AssignmentProblem, model: SubspaceModel) {
  const m = p.taskIds.length,
    n = p.agentIds.length,
    expected: number[][] = [];
  const walk = (t: number, used: Set<number>, path: number[]) => {
    if (t === m) {
      expected.push([...path]);
      return;
    }
    for (let a = 0; a < n; a++)
      if (!p.ineligible[t]![a] && !used.has(a)) {
        used.add(a);
        path.push(a);
        walk(t + 1, used, path);
        path.pop();
        used.delete(a);
      }
  };
  walk(0, new Set(), []);
  assert.equal(model.dimension, expected.length);
  assert.deepEqual([...model.assignmentAt], expected.flat());
  assert.deepEqual(
    [...model.energies],
    expected.map((xs) => -xs.reduce((sum, a, t) => sum + p.weights[t]![a]!, 0)),
  );
  for (const g of model.mixers) {
    const varied = g.label.startsWith('move')
      ? [Number(g.label.split('t')[1])]
      : g.label.split('t').slice(1).map(Number);
    const index = new Map<string, number[]>();
    for (let s = 0; s < expected.length; s++) {
      const key = JSON.stringify(expected[s]!.filter((_, i) => !varied.includes(i)));
      const prior = index.get(key);
      if (prior) prior.push(s);
      else index.set(key, [s]);
    }
    const actualGroups = [...index.values()].sort((a, b) => {
      const x = expected[a[0]!]!,
        y = expected[b[0]!]!;
      for (let i = 0; i < m; i++) if (!varied.includes(i) && x[i] !== y[i]) return x[i]! - y[i]!;
      return 0;
    });
    const order: number[] = [],
      runs: number[] = [];
    for (const group of actualGroups) {
      const start = order.length;
      order.push(...group);
      if (group.length >= 2) runs.push(start, order.length);
    }
    assert.deepEqual([...g.order], order, g.label);
    assert.deepEqual([...g.runs], runs, g.label);
  }
}
test('mixed-radix eligibility digits preserve every canonical assignment and move fiber beyond base-n safe range', () => {
  const p = problem(10, 64, (t, a) => a === t * 2 || a === t * 2 + 1);
  assert.ok(64n ** 10n > BigInt(Number.MAX_SAFE_INTEGER));
  const model = buildSubspaceModel(p, { dimensionCap: 1024 });
  assert.ok(model);
  assert.equal(model.dimension, 1024);
  verify(p, model);
});
test('colliding row choices preserve exact canonical provenance even when product bound exceeds actual dimension', () => {
  const p = problem(10, 64, (t, a) =>
    t < 2 ? a === 0 || a === 1 : a === t * 2 || a === t * 2 + 1,
  );
  const model = buildSubspaceModel(p, { dimensionCap: 512, objectivePrecision: 'exact-centered' });
  assert.ok(model);
  assert.equal(model.dimension, 512);
  verify(p, model);
  const clone = structuredClone(model);
  const solution = qaoaSolveSubspace(clone, { layers: 1, shots: 8, seed: 11 });
  assert.ok(solution.modelProvenanceDigest);
  assert.ok(Number.isFinite(solution.welfare));
});
test('paired specialization beyond base-n range reproduces all swap fibers, including identities', () => {
  const p = problem(16, 16, (t, a) => Math.floor(t / 2) === Math.floor(a / 2));
  const model = buildSubspaceModel(p, { dimensionCap: 256 });
  assert.ok(model);
  assert.equal(model.dimension, 256);
  assert.equal(model.mixers.length, 120);
  verify(p, model);
});
test('unsafe broad key products still fail closed, while specialized scheduler admits twelve tasks jointly', () => {
  assert.equal(
    buildSubspaceModel(
      problem(10, 64, () => true),
      { dimensionCap: 1 },
    ),
    null,
  );
  const s = new QuantumScheduler({
    scheduling: {
      quantumAlgorithm: 'quantum-qaoa',
      autoSchedule: false,
      quantum: { subspaceCap: 1, layers: 1, shots: 8, seed: 2 },
    },
  });
  try {
    for (let a = 0; a < 100; a++)
      s.registerAgent({
        id: 'a' + a,
        name: 'a' + a,
        type: 'developer',
        capabilities: ['cap' + a],
        state: 'idle',
        load: 0,
        position: { x: 0, y: 0, z: 0 },
        quantumEntanglement: [],
        lastHeartbeat: new Date(),
      });
    for (let t = 0; t < 12; t++)
      s.submitTask({
        name: 't' + t,
        type: 'batch',
        priority: 'high',
        requirements: [{ type: 'capability', name: 'cap' + t, value: null, weight: 1 }],
        dependencies: [],
        estimatedDuration: 100,
        actualDuration: 0,
        status: 'pending',
      });
    const r = s.scheduleBatchQuantum();
    assert.equal(r.assigned, 12);
    assert.equal(r.chunks, 1);
    assert.equal(r.subspace?.dimension, 1);
    assert.equal(r.optimalityEvidence?.batchGlobalOptimalityProven, false);
  } finally {
    s.shutdown();
  }
});
