import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rescheduleFixedCnotCircuit } from '../src/research/fixed-cnot-rescheduling.js';
import {
  synthesizeExactCnotDepth,
  verifyCnotDepthWitness,
} from '../src/research/exact-cnot-depth.js';
const arcs = (n: number) =>
  Array.from({ length: n }, (_, control) =>
    Array.from({ length: n }, (_, target) => ({ control, target })).filter(
      (x) => x.control !== x.target,
    ),
  ).flat();
const req = (n: number, targetRows: number[]) => ({
  contextId: 'linear-shard',
  qubits: n,
  targetRows,
  allowedArcs: arcs(n),
  maxStates: 500000,
  maxLayerApplications: 20_000_000,
});
test('exact directed CNOT depth compresses independent gates and proves a swap requires three layers', () => {
  const r = req(4, [1, 3, 4, 12]),
    a = synthesizeExactCnotDepth(r);
  assert.equal(a.status, 'optimal');
  assert.equal(a.depth, 1);
  assert.equal(a.cnotCount, 2);
  assert.equal(a.gateCountOptimalityClaimed, false);
  assert.equal(verifyCnotDepthWitness(r, a.layers!).valid, true);
  const swap = synthesizeExactCnotDepth(req(2, [2, 1]));
  assert.equal(swap.depth, 3);
  assert.equal(swap.lowerBoundDepth, 3);
});
test('directional connectivity, invertibility and search budgets cannot manufacture an optimum', () => {
  const r = { ...req(2, [3, 2]), allowedArcs: [{ control: 0, target: 1 }] };
  assert.equal(synthesizeExactCnotDepth(r).status, 'unreachable');
  assert.deepEqual(synthesizeExactCnotDepth(r).unreachableInfluence, { input: 1, output: 0 });
  assert.equal(
    synthesizeExactCnotDepth({ ...req(2, [2, 1]), maxStates: 1 }).status,
    'budget-exceeded',
  );
  assert.throws(() => synthesizeExactCnotDepth(req(2, [1, 1])), /invertible/);
  assert.throws(
    () =>
      verifyCnotDepthWitness(req(3, [1, 2, 4]), [
        [
          { control: 0, target: 1 },
          { control: 1, target: 2 },
        ],
      ]),
    /incidence/,
  );
});
test('every invertible three-bit map matches an independent truth-table BFS minimum CNOT depth', () => {
  const n = 3,
    N = 1 << n,
    A = arcs(n);
  const identity = Array.from({ length: N }, (_, x) => x),
    key = (a: number[]) => a.join(',');
  const distances = new Map([[key(identity), 0]]),
    queue = [identity];
  // For n=3 matching layers contain at most one CNOT. This oracle uses
  // truth tables rather than the implementation's GF(2) row matrices.
  for (const t of queue) {
    const d = distances.get(key(t))!;
    for (const a of A) {
      const u = t.map((x) => (x & (1 << a.control) ? x ^ (1 << a.target) : x)),
        k = key(u);
      if (!distances.has(k)) {
        distances.set(k, d + 1);
        queue.push(u);
      }
    }
  }
  assert.equal(queue.length, 168);
  for (const t of queue) {
    const rows = Array.from({ length: n }, (_, out) =>
      Array.from({ length: n }, (_, j) => ((t[1 << j]! >> out) & 1) << j).reduce(
        (a, b) => a | b,
        0,
      ),
    );
    const r = req(n, rows),
      result = synthesizeExactCnotDepth(r);
    assert.equal(result.depth, distances.get(key(t)));
    assert.equal(verifyCnotDepthWitness(r, result.layers!).valid, true);
  }
});
test('commutator resynthesis can reduce depth across alternative decompositions, not only reorder fixed gates', () => {
  const source = [
    { control: 0, target: 1 },
    { control: 1, target: 2 },
    { control: 0, target: 1 },
    { control: 1, target: 2 },
  ];
  const r = req(3, [1, 2, 5]);
  const fixed = rescheduleFixedCnotCircuit({ numQubits: 3, gates: source }, 10000);
  assert.equal(fixed.status, 'proven-optimal-fixed-exchange');
  assert.equal(fixed.certificate.depth, 4);
  assert.equal(
    verifyCnotDepthWitness(
      r,
      source.map((g) => [g]),
    ).valid,
    true,
  );
  const synthesized = synthesizeExactCnotDepth(r);
  assert.equal(synthesized.depth, 1);
  assert.equal(synthesized.cnotCount, 1);
  assert.equal(verifyCnotDepthWitness(r, synthesized.layers!).valid, true);
});
