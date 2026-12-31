import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateTimeBinFusionEvidence as evaluate,
  type TimeBinFusionRequest,
} from '../src/research/time-bin-fusion-evidence.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const s = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const mode = {
  firstBranchDelivery: p(1),
  secondBranchDelivery: p(1),
  coherenceRetention: p(1),
  otherTrialHeraldProbability: p(0),
  otherHeraldTargetPopulation: p(0),
};
const base: TimeBinFusionRequest = {
  contextId: 'ideal',
  twoSinglePairTrialProbability: p(1),
  sourceOneEarlyProbability: p(1, 2),
  sourceTwoEarlyProbability: p(1, 2),
  staticSwap: mode,
  activeGhz: mode,
  minimumHeraldProbability: p(1, 10),
  sqrtPrecisionBits: 80,
};
const num = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('same sources give distinct ideal swap and GHZ acceptance', () => {
  const r = evaluate(base);
  assert.deepEqual(r.swap.heraldProbability, s(1, 4));
  assert.deepEqual(r.ghz.heraldProbability, s(1, 2));
  assert.deepEqual(r.swap.conditionalFidelity, { lower: s(1), upper: s(1) });
  assert.deepEqual(r.ghz.conditionalFidelity, r.swap.conditionalFidelity);
});
test('identical early imbalance cancels in swapping but accumulates in GHZ', () => {
  const r = evaluate({
    ...base,
    sourceOneEarlyProbability: p(4, 5),
    sourceTwoEarlyProbability: p(4, 5),
  });
  assert.deepEqual(r.swap.conditionalFidelity, { lower: s(1), upper: s(1) });
  assert.deepEqual(r.ghz.heraldProbability, s(17, 25));
  assert.ok(Math.abs(num(r.ghz.conditionalFidelity!.lower) - 25 / 34) < 1e-14);
});
test('false herald throughput and physical coherence witness are distinct', () => {
  const noisy = { ...mode, otherTrialHeraldProbability: p(1), otherHeraldTargetPopulation: p(0) };
  const r = evaluate({ ...base, twoSinglePairTrialProbability: p(1, 2), activeGhz: noisy });
  assert.deepEqual(r.ghz.heraldProbability, s(3, 4));
  assert.equal(r.ghz.strictHalfWitness, false);
  assert.ok(Math.abs(num(r.ghz.conditionalFidelity!.lower) - 1 / 3) < 1e-14);
  const z = evaluate({ ...base, sourceOneEarlyProbability: p(1), sourceTwoEarlyProbability: p(0) });
  assert.equal(z.ghz.conditionalFidelity, null);
  assert.equal(z.ghz.deliveryCertified, false);
});
test('direct floating density block oracle lies in widened directed bounds on 40 fixtures', () => {
  for (let k = 0; k < 40; k++) {
    const ea = ((k % 9) + 1) / 10,
      eb = (((k * 3) % 9) + 1) / 10,
      pair = 0.7,
      c = (k % 5) / 5,
      ta = 0.9,
      tb = 0.8,
      h = 0.2;
    const q = {
      ...mode,
      firstBranchDelivery: p(9, 10),
      secondBranchDelivery: p(4, 5),
      coherenceRetention: p(k % 5, 5),
      otherTrialHeraldProbability: p(1, 5),
      otherHeraldTargetPopulation: p(1, 3),
    };
    const r = evaluate({
      ...base,
      twoSinglePairTrialProbability: p(7, 10),
      sourceOneEarlyProbability: p((k % 9) + 1, 10),
      sourceTwoEarlyProbability: p(((k * 3) % 9) + 1, 10),
      staticSwap: q,
      activeGhz: q,
    });
    for (const [a, b, v] of [
      [(ea * (1 - eb)) / 2, ((1 - ea) * eb) / 2, r.swap],
      [ea * eb, (1 - ea) * (1 - eb), r.ghz],
    ] as const) {
      const A = pair * a * ta,
        B = pair * b * tb,
        C = (1 - pair) * h,
        H = A + B + C;
      const f = ((A + B + C / 3) / 2 + c * Math.sqrt(A * B)) / H;
      assert.ok(
        num(v.conditionalFidelity!.lower) <= f + 1e-14 &&
          num(v.conditionalFidelity!.upper) >= f - 1e-14,
      );
      assert.equal(v.strictHalfWitness, f > 0.5);
    }
  }
});
