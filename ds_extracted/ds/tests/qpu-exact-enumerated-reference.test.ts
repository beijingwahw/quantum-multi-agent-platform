import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import { exactQpuWelfareModel } from '../src/core/qpu/exact-assignment-welfare.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';
const p: AssignmentProblem = {
  taskIds: ['large', 'small'],
  agentIds: Array.from({ length: 9 }, (_, i) => 'a' + i),
  weights: [
    [1e20, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 1, 0, 0, 0, 0, 0, 0, 0],
  ],
  ineligible: [
    [false, true, true, true, true, true, true, true, true],
    [true, false, false, true, true, true, true, true, true],
  ],
  couplings: new Map(),
  penaltyOneHot: 4,
  penaltyCapacity: 4,
};
for (const connected of [false, true])
  test(
    'beyond small-qubit cutoff ' +
      (connected ? 'connected enumeration' : 'disconnected exact factors') +
      ' exposes hidden dyadic gap even if welfare ratio rounds to one',
    async () => {
      const problem = structuredClone(p);
      if (connected) problem.ineligible[0]![1] = false;
      const b: QuantumBackend = {
        name: 'fixture',
        realHardware: false,
        isAvailable: () => true,
        async solveIsing(_h, _J, n) {
          const spins = Array<number>(n).fill(1);
          spins[0] = -1;
          spins[11] = -1;
          return {
            spins: [spins],
            energies: [0],
            occurrences: [1],
            solver: 'fixture',
            realHardware: false,
          };
        },
      };
      const x = await solveAssignmentOnBackend(problem, b);
      assert.deepEqual(x.assignment, [0, 2]);
      assert.equal(x.welfare, 1e20);
      assert.equal(x.optimality?.optimal, 1e20);
      assert.equal(
        x.welfareEvidence?.referenceStatus,
        connected ? 'exact-enumerated' : 'exact-factorized',
      );
      assert.equal(x.welfareEvidence?.optimumMatched, false);
      assert.equal(x.welfareEvidence?.exactGapUnits, (1n << 1074n).toString());
      if (connected) assert.equal(x.welfareEvidence?.enumeration?.complete, true);
      else {
        assert.equal(x.welfareEvidence?.factorization?.componentCount, 2);
        assert.equal(x.welfareEvidence?.factorization?.feasibleAssignmentCount, '2');
      }
    },
  );
test('bounded reference cannot label an incumbent optimal after budget exhaustion', () => {
  const m = exactQpuWelfareModel(p);
  const x = m.boundedOptimum({ maxNodes: 1, maxWork: 1 });
  assert.equal(x.complete, false);
  assert.equal(x.optimumUnits, null);
  const y = m.boundedOptimum({ maxNodes: 100, maxWork: 100 });
  assert.equal(y.complete, true);
  assert.equal(y.optimumUnits, m.smallOptimum());
  assert.equal(y.feasibleAssignments, 2);
});

test('bounded exact reference agrees with independent exhaustive integer scoring on 64 masked coupled assignments', () => {
  let seed = 193;
  const rnd = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 7) % n;
  };
  const scale = 1n << 1074n;
  for (let c = 0; c < 64; c++) {
    const m = 1 + rnd(4),
      n = m + rnd(3),
      N = m * n;
    const p: AssignmentProblem = {
      taskIds: Array.from({ length: m }, (_, i) => 't' + i),
      agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
      weights: Array.from({ length: m }, () => Array.from({ length: n }, () => rnd(9) - 4)),
      ineligible: Array.from({ length: m }, () => Array.from({ length: n }, () => rnd(5) === 0)),
      couplings: new Map(),
      penaltyOneHot: 2,
      penaltyCapacity: 2,
    };
    for (let i = 0; i < 8; i++) {
      const x = rnd(N),
        y = rnd(N);
      if (x !== y) p.couplings.set(Math.min(x, y) * N + Math.max(x, y), rnd(7) - 3);
    }
    let best: number | null = null,
      count = 0;
    function visit(a: number[]) {
      if (a.length === m) {
        let score = a.reduce((s, v, t) => s + p.weights[t]![v]!, 0);
        for (const [key, w] of p.couplings) {
          const l = Math.floor(key / N),
            r = key % N;
          if (a[Math.floor(l / n)] === l % n && a[Math.floor(r / n)] === r % n) score += w;
        }
        count++;
        if (best === null || score > best) best = score;
        return;
      }
      for (let q = 0; q < n; q++)
        if (!a.includes(q) && !p.ineligible[a.length]![q]) visit([...a, q]);
    }
    visit([]);
    const observed = exactQpuWelfareModel(p).boundedOptimum({ maxNodes: 100000, maxWork: 1000000 });
    assert.equal(observed.complete, true);
    assert.equal(observed.feasibleAssignments, count);
    assert.equal(observed.optimumUnits, best === null ? null : BigInt(best) * scale);
  }
});

test('exact score and census share an independent frozen input model', () => {
  const original = structuredClone(p),
    m = exactQpuWelfareModel(original);
  const before = m.boundedOptimum({ maxNodes: 100, maxWork: 100 });
  original.ineligible[1]!.fill(true);
  original.weights[0]!.fill(-99);
  assert.deepEqual(m.boundedOptimum({ maxNodes: 100, maxWork: 100 }), before);
});
