import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCategoricalMappingRobustPrediction } from '../src/research/categorical-mapping-robust-prediction.js';
const r = {
  denominator: 10,
  outcomes: [
    { id: 'a', lowerNumerator: 1, upperNumerator: 5 },
    { id: 'b', lowerNumerator: 2, upperNumerator: 6 },
    { id: 'c', lowerNumerator: 0, upperNumerator: 7 },
  ],
  alternatives: [
    { id: 'A', actualOutcomeCosts: [1, 8, 4] },
    { id: 'B', actualOutcomeCosts: [5, 2, 6] },
    { id: 'C', actualOutcomeCosts: [4, 4, 4] },
  ],
};
test('exact categorical worst-cost and regret witnesses agree with full integer probability census', () => {
  const p = certifyCategoricalMappingRobustPrediction(r);
  const masses: number[][] = [];
  for (let a = 1; a <= 5; a++)
    for (let b = 2; b <= 6; b++) {
      const c = 10 - a - b;
      if (c >= 0 && c <= 7) masses.push([a, b, c]);
    }
  const cost = (a: (typeof r.alternatives)[number], m: number[]) =>
    a.actualOutcomeCosts.reduce((s, x, i) => s + x * m[i]!, 0);
  for (const row of p.alternatives) {
    const a = r.alternatives.find((x) => x.id === row.id)!;
    assert.equal(Number(row.worstCost.numerator), Math.max(...masses.map((m) => cost(a, m))));
    assert.equal(
      Number(row.worstRegret.witness.numerator),
      Math.max(
        ...masses.map((m) => cost(a, m) - Math.min(...r.alternatives.map((b) => cost(b, m)))),
      ),
    );
  }
  assert.throws(
    () => certifyCategoricalMappingRobustPrediction({ ...r, denominator: 2 }),
    /Invalid bounded|Infeasible/,
  );
});
