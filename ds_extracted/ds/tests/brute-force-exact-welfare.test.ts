import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bruteForceOptimum,
  couplingKey,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const p: AssignmentProblem = {
  taskIds: ['t0', 't1'],
  agentIds: ['a', 'b'],
  weights: [
    [1e16, 1e16],
    [1, 0],
  ],
  ineligible: [
    [false, false],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 1,
  penaltyCapacity: 1,
};
test('exact hard reference chooses 1e16+1 over a rounded tie at 1e16', () => {
  const a = bruteForceOptimum(p);
  assert.deepEqual(a.assignment, [1, 0]);
  assert.equal(a.welfare, 1e16);
  assert.equal(a.exactWelfareUnits, (exactBinary64Units(1e16) + exactBinary64Units(1)).toString());
  assert.notEqual(a.exactRankingUnits[0], a.exactRankingUnits[1]);
});
test('exact ranking preserves negative and cancellation cases, bounded top K and hard infeasibility', () => {
  const q = {
    ...p,
    weights: [
      [1e16, 1e16],
      [-1e16, -1e16],
    ],
    couplings: new Map([
      [couplingKey(0, 3, 4), -1],
      [couplingKey(1, 2, 4), 1],
    ]),
  };
  const a = bruteForceOptimum(q, 1);
  assert.deepEqual(a.assignment, [1, 0]);
  assert.equal(a.welfare, 1);
  assert.deepEqual(a.ranking, [1]);
  assert.equal(a.validCount, 2);
  assert.deepEqual(bruteForceOptimum(q, 0).ranking, []);
  assert.throws(() => bruteForceOptimum(q, 1, 1), /work/);
  const b = bruteForceOptimum({
    ...q,
    ineligible: [
      [false, true],
      [false, true],
    ],
  });
  assert.equal(b.validCount, 0);
  assert.equal(b.exactWelfareUnits, null);
});

test('60 independent exact permutation censuses preserve ordered top-K and feasible cardinality', () => {
  for (let trial = 0; trial < 60; trial++) {
    const m = 1 + (trial % 4),
      n = m + (trial % 3),
      weights = Array.from({ length: m }, (_, t) =>
        Array.from(
          { length: n },
          (_, a) =>
            [1e16, -1e16, 1, -1, 0, 0.125, Number.MIN_VALUE][
              (trial * 7 + t * 3 + a * 5 + t * a) % 7
            ]!,
        ),
      ),
      ineligible = Array.from({ length: m }, (_, t) =>
        Array.from({ length: n }, (_, a) => (trial + t * 11 + a * 3 + t * a) % 9 === 0),
      ),
      couplings = new Map<number, number>();
    for (let i = 0; i < m * n; i++)
      for (let j = i + 1; j < m * n; j++)
        if ((trial + i * 13 + j * 7) % 19 === 0)
          couplings.set(couplingKey(i, j, m * n), [1e16, -1e16, 1, -1, 0.25][(i + j + trial) % 5]!);
    const p = {
      taskIds: Array.from({ length: m }, (_, i) => 't' + i),
      agentIds: Array.from({ length: n }, (_, i) => 'a' + i),
      weights,
      ineligible,
      couplings,
      penaltyOneHot: 1,
      penaltyCapacity: 1,
    };
    const rows: Array<{ assignment: number[]; units: bigint }> = [];
    function census(a: number[]) {
      if (a.length === m) {
        let units = a.reduce((s, v, t) => s + exactBinary64Units(weights[t]![v]!), 0n);
        for (const [key, c] of couplings) {
          const i = Math.floor(key / (m * n)),
            j = key % (m * n);
          if (a[Math.floor(i / n)] === i % n && a[Math.floor(j / n)] === j % n)
            units += exactBinary64Units(c);
        }
        rows.push({ assignment: [...a], units });
        return;
      }
      for (let j = 0; j < n; j++)
        if (!a.includes(j) && !ineligible[a.length]![j]) census([...a, j]);
    }
    census([]);
    rows.sort((a, b) => (a.units > b.units ? -1 : a.units < b.units ? 1 : 0));
    const k = trial % 8,
      actual = bruteForceOptimum(p, k);
    assert.equal(actual.validCount, rows.length);
    assert.deepEqual(
      actual.exactRankingUnits,
      rows.slice(0, k).map((x) => x.units.toString()),
    );
    assert.deepEqual(actual.assignment, rows[0]?.assignment ?? []);
    assert.equal(actual.exactWelfareUnits, rows[0]?.units.toString() ?? null);
  }
});
