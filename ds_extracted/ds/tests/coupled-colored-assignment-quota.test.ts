import assert from 'node:assert/strict';
import { test } from 'node:test';
import { couplingKey, type AssignmentProblem } from '../src/core/quantum-optimizer.js';
import {
  optimizeCoupledColoredAssignmentQuotas,
  type CoupledColoredAssignmentQuotaRequest,
} from '../src/research/coupled-colored-assignment-quota.js';
const make = (): AssignmentProblem => ({
  taskIds: ['t0', 't1', 't2'],
  agentIds: ['a0', 'a1', 'a2'],
  weights: [
    [10, 0, 0],
    [0, 10, 0],
    [0, 0, 0],
  ],
  ineligible: [
    [false, false, false],
    [false, false, false],
    [false, false, false],
  ],
  couplings: new Map([[couplingKey(1, 5, 9), 50]]),
  penaltyOneHot: 100,
  penaltyCapacity: 100,
});
const unit = { color: 'reserved', units: 1 };
const r: CoupledColoredAssignmentQuotaRequest = {
  problem: make(),
  labels: [
    [null, unit, null],
    [null, null, unit],
    [null, null, null],
  ],
  quotas: [{ color: 'reserved', minimumUnits: 1 }],
  objective: 'strict-quotas',
  maxNodes: 1000,
  maxWork: 10000,
};
test('coupled quota optimum retains assignment history and exact signed pair reward', () => {
  const result = optimizeCoupledColoredAssignmentQuotas(r);
  assert.equal(result.status, 'optimal-strict-quota');
  assert.equal(result.assignment?.welfareNumerator, (50n << 1074n).toString());
  assert.deepEqual(
    result.assignment?.pairs.map((x) => x.agent),
    ['a1', 'a2', 'a0'],
  );
  assert.equal(result.assignment?.quotas[0]?.achievedUnits, 2);
  const impossible = optimizeCoupledColoredAssignmentQuotas({
    ...r,
    quotas: [{ color: 'reserved', minimumUnits: 3 }],
  });
  assert.equal(impossible.status, 'strict-quota-infeasible');
  assert.equal(impossible.relaxedWitness?.totalDeficitUnits, 1);
  const exhausted = optimizeCoupledColoredAssignmentQuotas({ ...r, maxWork: 1 });
  assert.equal(exhausted.status, 'budget-exhausted');
  assert.equal(exhausted.assignment, null);
  const p = make();
  p.ineligible[0]![1] = true;
  assert.throws(() => optimizeCoupledColoredAssignmentQuotas({ ...r, problem: p }), /label/);
});
test('24 seeded coupled quota censuses match independent explicit permutation oracle', () => {
  let seed = 1382;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 24; trial++) {
    const p = make();
    p.weights = p.weights.map((row) => row.map(() => draw(9) - 4));
    p.ineligible = p.ineligible.map((row) => row.map(() => draw(6) === 0));
    const terms: Array<{ x: number; y: number; v: number }> = [];
    p.couplings.clear();
    for (let x = 0; x < 9; x++)
      for (let y = x + 1; y < 9; y++)
        if (draw(4) === 0) {
          const v = draw(15) - 7;
          terms.push({ x, y, v });
          p.couplings.set(couplingKey(x, y, 9), v);
        }
    const labels = p.ineligible.map((row) => row.map((v) => (v || draw(2) === 0 ? null : unit)));
    const minimum = draw(4);
    let best: { d: number; w: number } | null = null;
    for (const a of [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ]) {
      if (a.some((v, t) => p.ineligible[t]![v])) continue;
      const selected = new Set(a.map((v, t) => t * 3 + v));
      const d = Math.max(0, minimum - a.filter((v, t) => labels[t]![v] !== null).length);
      const w =
        a.reduce((s, v, t) => s + p.weights[t]![v]!, 0) +
        terms.filter((z) => selected.has(z.x) && selected.has(z.y)).reduce((s, z) => s + z.v, 0);
      if (best === null || d < best.d || (d === best.d && w > best.w)) best = { d, w };
    }
    const result = optimizeCoupledColoredAssignmentQuotas({
      ...r,
      problem: p,
      labels,
      quotas: [{ color: 'reserved', minimumUnits: minimum }],
      objective: 'minimum-total-deficit',
    });
    if (best === null) assert.equal(result.status, 'hard-injection-infeasible');
    else {
      assert.equal(result.assignment?.totalDeficitUnits, best.d);
      assert.equal(result.assignment?.welfareNumerator, (BigInt(best.w) << 1074n).toString());
    }
  }
});
test('sparse quota labels cannot silently become uncolored', () => {
  const labels = r.labels.map((row) => [...row]);
  Reflect.deleteProperty(labels[0]!, 0);
  assert.throws(() => optimizeCoupledColoredAssignmentQuotas({ ...r, labels }), /Missing explicit/);
});
