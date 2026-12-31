import test from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyGkpWeylShots as certify,
  type WeylShotGroup,
} from '../src/research/gkp-weyl-shot-witness.js';
const theta = { lower: 1, upper: 1, denominator: 1, failureNumerator: 0, failureDenominator: 1 };
const group = (settingId: string, n = 100): WeylShotGroup => ({
  settingId,
  sampleScale: 10,
  quantizationErrorUnits: 0,
  samplingRadiusNumerator: 1,
  samplingRadiusDenominator: 5,
  samples: Array.from({ length: n }, (_, i) => ({
    id: settingId + i,
    realUnits: 10,
    imagUnits: 0,
  })),
});
const base = {
  contextId: 'GKP-shot',
  assumption:
    'iid-within-each-separate-true-unit-circle-ensemble-and-declared-quantization' as const,
  thetaAOverPi: theta,
  thetaBOverPi: theta,
  first: group('x'),
  second: group('p'),
};
test('finite shot complex Markov confidence is exact and joint over disjoint Weyl settings', () => {
  const result = certify(base);
  assert.equal(result.first.realLower, 800_000_000);
  assert.equal(result.first.imagLower, -200_000_000);
  assert.equal(result.first.failureNumerator, 250_000_000);
  assert.deepEqual(result.witness.jointConfidenceLower, { numerator: '1', denominator: '2' });
  assert.equal(result.witness.nptCertified, true);
  const low = certify({ ...base, first: group('x', 3), second: group('p', 3) });
  assert.equal(low.witness.entanglementCertified, false);
});
test('quantization is added outward, including negative mean, and invalid unit-circle boxes fail closed', () => {
  const g = {
    ...group('x'),
    quantizationErrorUnits: 1,
    samples: group('x').samples.map((s) => ({ ...s, realUnits: -9 })),
  };
  const result = certify({ ...base, first: g });
  assert.equal(result.first.realLower, -1000000000);
  assert.equal(result.first.realUpper, -600000000);
  assert.throws(
    () => certify({ ...base, first: { ...g, quantizationErrorUnits: 0 } }),
    /unit-circle/,
  );
  assert.throws(
    () => certify({ ...base, second: { ...group('p'), samples: group('x').samples } }),
    /repeated/,
  );
});
test('non-integer probability and interval operations round conservatively on the output grid', () => {
  const r = { ...group('x', 13), samplingRadiusNumerator: 2, samplingRadiusDenominator: 3 };
  const result = certify({ ...base, first: r });
  assert.equal(result.first.realLower, 333333333);
  assert.equal(result.first.imagUpper, 666666667);
  assert.equal(result.first.failureNumerator, 173076924);
});
