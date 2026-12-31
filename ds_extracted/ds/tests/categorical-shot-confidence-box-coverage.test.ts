import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCategoricalShotConfidenceBox } from '../src/research/categorical-shot-confidence-box.js';
import { verifyCategoricalShotConfidenceBox } from '../src/research/categorical-shot-confidence-box-replay.js';
test('finite exact multinomial sampling census verifies conservative simultaneous outward box at rational probability fixtures', () => {
  const N = 4,
    Q = 5,
    outcomes = ['a', 'b', 'c'];
  // Each of the 3^4 ordered IID outcome sequences is explicitly weighted by
  // the rational law; no random sample or floating coverage estimate.
  const patterns: number[][] = [];
  function enumerate(xs: number[]) {
    if (xs.length === N) {
      patterns.push(xs);
      return;
    }
    for (let j = 0; j < 3; j++) enumerate([...xs, j]);
  }
  enumerate([]);
  const boxes = patterns.map((xs, i) => {
    const r = {
      modelId: 'finite-categorical-census-' + i,
      outcomes,
      shots: xs.map((x, j) => ({ id: String(j), outcomeId: outcomes[x]! })),
      assumption: 'fixed-iid-categorical-outcome-shots' as const,
      alphaPerEndpoint: { numerator: '1', denominator: '30' },
      maximumFamilyAlpha: { numerator: '1', denominator: '5' },
      gridBits: 8,
      maxIntegerBits: 10000,
      maximumWork: 100000,
    };
    const p = certifyCategoricalShotConfidenceBox(r),
      replay = verifyCategoricalShotConfidenceBox(r, p, 1000);
    assert.equal(replay.status, 'verified-categorical-shot-confidence-box');
    if (!replay.certificate) throw new Error('Missing categorical confidence certificate');
    return replay.certificate.box;
  });
  for (let a = 0; a <= Q; a++)
    for (let b = 0; b <= Q - a; b++) {
      const truth = [a, b, Q - a - b];
      let covered = 0n;
      for (const [i, xs] of patterns.entries()) {
        const box = boxes[i]!,
          mass = xs.reduce((v, j) => v * BigInt(truth[j]!), 1n);
        if (
          box.outcomes.every(
            (x, j) =>
              x.lowerNumerator * Q <= truth[j]! * box.denominator &&
              truth[j]! * box.denominator <= x.upperNumerator * Q,
          )
        )
          covered += mass;
      }
      assert.ok(5n * covered >= 4n * BigInt(Q) ** BigInt(N));
    }
});
