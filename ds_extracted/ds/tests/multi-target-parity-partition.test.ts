import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeMultiTargetParityPartition as plan,
  type MultiTargetParityPartitionRequest,
} from '../src/research/multi-target-parity-partition.js';
const qubits = ['a', 'b', 'c', 'd'];
const r: MultiTargetParityPartitionRequest = {
  contextId: 'partition',
  angleUnitId: 'fixed',
  qubits,
  directedCnotCosts: qubits.flatMap((target) =>
    qubits.filter((c) => c !== target).map((control) => ({ control, target, cost: 1 })),
  ),
  terms: [
    { qubits: ['a', 'b', 'c'], angleUnits: 5 },
    { qubits: ['a', 'b', 'd'], angleUnits: 7 },
    { qubits: ['a', 'c', 'd'], angleUnits: -2 },
  ],
  maxStates: 10000,
  maxWork: 100000,
};
test('global closed-star partition shares the best pivot and can reject missing directed controls', () => {
  const a = plan(r);
  assert.equal(a.minimumCost, '8');
  assert.equal(a.independentTermCost, '12');
  assert.equal(a.groups.length, 1);
  assert.equal(plan({ ...r, directedCnotCosts: [] }).minimumCost, null);
  assert.throws(() => plan({ ...r, maxWork: 1 }), /work/);
});
test('24 independent exhaustive pivot assignments and parity permutations agree with partition optimum', () => {
  for (let trial = 0; trial < 24; trial++) {
    const directedCnotCosts = r.directedCnotCosts.map((e, i) => ({
        ...e,
        cost: 1 + ((trial * 7 + i * 3) % 5),
      })),
      terms = r.terms.slice(0, 2 + (trial % 2));
    const cost = (pivot: string, a: readonly string[], b: readonly string[]) =>
      qubits
        .filter((q) => q !== pivot && a.includes(q) !== b.includes(q))
        .reduce(
          (v, control) =>
            v + directedCnotCosts.find((e) => e.control === control && e.target === pivot)!.cost,
          0,
        );
    let best = Infinity;
    function tour(pivot: string, left: number[], at: readonly string[], v: number): number {
      if (left.length === 0) return v + cost(pivot, at, []);
      return Math.min(
        ...left.map((i) =>
          tour(
            pivot,
            left.filter((j) => j !== i),
            terms[i]!.qubits,
            v + cost(pivot, at, terms[i]!.qubits),
          ),
        ),
      );
    }
    function assign(i: number, pivots: string[]) {
      if (i === terms.length) {
        let total = 0;
        for (const p of new Set(pivots))
          total += tour(
            p,
            terms.flatMap((_t, k) => (pivots[k] === p ? [k] : [])),
            [],
            0,
          );
        best = Math.min(best, total);
        return;
      }
      for (const pivot of terms[i]!.qubits) assign(i + 1, [...pivots, pivot]);
    }
    assign(0, []);
    assert.equal(plan({ ...r, directedCnotCosts, terms }).minimumCost, String(best));
  }
});
