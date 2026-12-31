import test from 'node:test';
import assert from 'node:assert/strict';
import { certifyTwoProjectorResourceLadder as certify } from '../src/research/two-projector-resource-ladder.js';
const base = {
  overlapSquaredNumerator: 1,
  overlapSquaredDenominator: 4,
  particles: 2,
  referenceAvailable: true,
  conjugateProbeAvailable: true,
  jointReadoutAvailable: true,
  particleLabelsAvailable: true,
  bellProbeAvailable: true,
};
test('exact squared overlap endpoints distinguish single-reference, conjugate product and Bell pair rungs', () => {
  const low = certify(base);
  assert.equal(low.singleReference.compatible, true);
  assert.deepEqual(low.conjugateProduct?.referenceWeight, { numerator: '1', denominator: '3' });
  assert.equal(low.conjugateProduct?.jointReadoutRequired, false);
  assert.deepEqual(low.conjugateProduct?.localInformationFraction.lower, {
    numerator: '1',
    denominator: '1',
  });
  const high = certify({ ...base, overlapSquaredDenominator: 2, referenceAvailable: false });
  assert.equal(high.singleReference.compatible, false);
  assert.deepEqual(high.conjugateProduct?.referenceWeight, { numerator: '0', denominator: '1' });
  assert.deepEqual(high.conjugateProduct?.localInformationFraction.lower, {
    numerator: '1',
    denominator: '2',
  });
  assert.deepEqual(high.entangledTwoParticleBell?.traceInverse, {
    numerator: '1',
    denominator: '2',
  });
  assert.equal(high.entangledTwoParticleBell?.fullCompatibilityAtOrthogonalAxes, true);
});
test('interior product geometry compatibility does not imply locally available optimal measurement', () => {
  const result = certify({
    ...base,
    overlapSquaredNumerator: 3,
    overlapSquaredDenominator: 8,
    particles: 4,
    particleLabelsAvailable: false,
  });
  assert.deepEqual(result.conjugateProduct?.referenceWeight, { numerator: '1', denominator: '5' });
  assert.deepEqual(result.conjugateProduct?.individualCurvatureSquared, {
    numerator: '1',
    denominator: '2',
  });
  assert.equal(result.conjugateProduct?.fullReadoutAvailable, false);
  assert.equal(result.entangledTwoParticleBell, null);
  assert.equal(
    certify({
      ...base,
      overlapSquaredNumerator: 3,
      overlapSquaredDenominator: 8,
      referenceAvailable: false,
    }).conjugateProduct,
    null,
  );
  assert.equal(certify({ ...base, particles: 3 }).conjugateProduct, null);
});
test('direct floating scalar checks lie inside every outward local readout bracket on 32 rational overlaps', () => {
  const value = (v: { numerator: string; denominator: string }) =>
    Number(v.numerator) / Number(v.denominator);
  for (let i = 0; i < 32; i++) {
    const p = 32 + i,
      d = 128,
      r = certify({
        ...base,
        overlapSquaredNumerator: p,
        overlapSquaredDenominator: d,
        particles: 8,
      });
    const x = r.conjugateProduct!;
    const fraction = (1 + Math.sqrt(2 - (4 * p) / d)) / 2,
      cost = 2 / (8 * fraction);
    assert.ok(
      value(x.localInformationFraction.lower) <= fraction &&
        fraction <= value(x.localInformationFraction.upper),
    );
    assert.ok(
      value(x.localReadoutTraceInverse.lower) <= cost &&
        cost <= value(x.localReadoutTraceInverse.upper),
    );
  }
});
