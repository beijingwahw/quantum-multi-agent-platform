import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCategoricalMappingRobustPrediction } from '../src/research/categorical-mapping-robust-prediction.js';
import { verifyCategoricalMappingRobustPrediction } from '../src/research/categorical-mapping-robust-prediction-replay.js';
test('64 seeded feasible categorical boxes match complete small integer probability population and independent witness replay', () => {
  let seed = 962;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const D = 3 + draw(8),
      K = 3 + draw(2),
      known = Array<number>(K).fill(0);
    for (let j = 0; j < D; j++) {
      const i = draw(K);
      known[i] = known[i]! + 1;
    }
    const outcomes = known.map((x, i) => ({
      id: String(i),
      lowerNumerator: draw(x + 1),
      upperNumerator: x + draw(D - x + 1),
    }));
    const alternatives = Array.from({ length: 3 + draw(3) }, (_, i) => ({
      id: String(i),
      actualOutcomeCosts: Array.from({ length: K }, () => draw(21)),
    }));
    const r = { denominator: D, outcomes, alternatives },
      report = certifyCategoricalMappingRobustPrediction(r);
    assert.equal(
      verifyCategoricalMappingRobustPrediction(r, report).status,
      'verified-categorical-mapping-robust-prediction',
    );
    const maxCost = Array<number>(alternatives.length).fill(-Infinity),
      maxRegret = Array<number>(alternatives.length).fill(-Infinity);
    function visit(i: number, remaining: number, values: number[]) {
      if (i === K) {
        if (remaining !== 0) return;
        const costs = alternatives.map((a) =>
            a.actualOutcomeCosts.reduce((v, c, j) => v + c * values[j]!, 0),
          ),
          best = Math.min(...costs);
        costs.forEach((v, j) => {
          maxCost[j] = Math.max(maxCost[j]!, v);
          maxRegret[j] = Math.max(maxRegret[j]!, v - best);
        });
        return;
      }
      const bound = outcomes[i]!;
      for (let a = bound.lowerNumerator; a <= Math.min(bound.upperNumerator, remaining); a++)
        visit(i + 1, remaining - a, [...values, a]);
    }
    visit(0, D, []);
    assert.deepEqual(
      report.alternatives.map((x) => Number(x.worstCost.numerator)),
      maxCost,
    );
    assert.deepEqual(
      report.alternatives.map((x) => Number(x.worstRegret.witness.numerator)),
      maxRegret,
    );
    assert.equal(report.minimaxCostId, String(maxCost.indexOf(Math.min(...maxCost))));
    assert.equal(report.minimaxRegretId, String(maxRegret.indexOf(Math.min(...maxRegret))));
  }
});
