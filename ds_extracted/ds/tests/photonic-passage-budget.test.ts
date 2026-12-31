import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePhotonicPassageBudget as evaluate,
  type PhotonicPassageBudgetRequest,
} from '../src/research/photonic-passage-budget.js';
const p = (numerator: number, denominator = 1) => ({ numerator, denominator });
const exact = (n: number, d = 1) => ({ lower: p(n, d), upper: p(n, d) });
const S = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const base: PhotonicPassageBudgetRequest = {
  contextId: 'passage-fixture',
  incoherentPassages: [exact(1, 10), exact(1, 10)],
  dependence: 'independent',
  coherentCorrectness: exact(9, 10),
  incoherentCorrectness: exact(3, 10),
  minimumDelivery: p(4, 5),
  baselineCorrectness: p(3, 4),
  maxRationalBits: 4096,
};
test('same marginals distinguish independent and unknown event dependence', () => {
  const a = evaluate(base),
    b = evaluate({ ...base, dependence: 'unknown' });
  assert.deepEqual(a.anyIncoherence, { lower: S(19, 100), upper: S(19, 100) });
  assert.deepEqual(a.unfiltered.conditionalCorrectness, { lower: S(393, 500), upper: S(393, 500) });
  assert.equal(a.unfiltered.status, 'strict-model-margin');
  assert.deepEqual(b.anyIncoherence, { lower: S(1, 10), upper: S(1, 5) });
  assert.deepEqual(b.unfiltered.conditionalCorrectness, { lower: S(39, 50), upper: S(21, 25) });
});
test('filter purity and unconditional throughput cannot be equated', () => {
  const r = evaluate({
    ...base,
    minimumDelivery: p(9, 10),
    filter: {
      coherentTransmission: exact(1),
      incoherentTransmission: exact(0),
      acceptedCoherentCorrectness: exact(9, 10),
      acceptedIncoherentCorrectness: exact(0),
    },
  });
  assert.deepEqual(r.filtered?.delivery, { lower: S(81, 100), upper: S(81, 100) });
  assert.deepEqual(r.filtered?.conditionalCorrectness, { lower: S(9, 10), upper: S(9, 10) });
  assert.equal(r.filtered?.status, 'delivery-not-certified');
  const z = evaluate({
    ...base,
    filter: {
      coherentTransmission: { lower: p(0), upper: p(1) },
      incoherentTransmission: exact(0),
      acceptedCoherentCorrectness: exact(1),
      acceptedIncoherentCorrectness: exact(0),
    },
  });
  assert.equal(z.filtered?.status, 'undefined-delivery-possible');
  assert.equal(z.filtered?.conditionalDefinedThroughout, false);
});
test('heterogeneous passage result agrees with independent event enumeration', () => {
  for (let seed = 0; seed < 40; seed++) {
    const q = Array.from({ length: 5 }, (_, i) => (seed * 7 + i * 3) % 9);
    const v = evaluate({ ...base, incoherentPassages: q.map((n) => exact(n, 10)) });
    let bad = 0;
    for (let mask = 1; mask < 32; mask++) {
      let m = 1;
      for (let j = 0; j < 5; j++) m *= (mask >> j) & 1 ? q[j]! : 10 - q[j]!;
      bad += m;
    }
    const a = v.anyIncoherence.lower;
    assert.equal(BigInt(a.numerator) * 100000n, BigInt(a.denominator) * BigInt(bad));
  }
});
test('validation rejects reversed ranges, holes and exhausted arithmetic', () => {
  assert.throws(
    () => evaluate({ ...base, incoherentPassages: [{ lower: p(1), upper: p(0) }] }),
    /Reversed/,
  );
  assert.throws(() => evaluate({ ...base, incoherentPassages: Array(1) as never }), /Missing/);
  assert.throws(() => evaluate({ ...base, maxRationalBits: 3 }), /budget/);
});
