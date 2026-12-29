import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyMbloEasiness as certify,
  type MbloEasinessRequest,
} from '../src/research/mblo-easiness-certificate.js';
const fixture: MbloEasinessRequest = {
  contextId: 'mblo',
  architecture: 'paper-brickwork-uniform-homodyne',
  modes: 100,
  completeStages: 50,
  squeezingVarianceNumerator: 1,
  squeezingVarianceDenominator: 140,
  homodyneEfficiencyNumerator: 1,
  homodyneEfficiencyDenominator: 1,
  maxPowerBits: 65536,
};
test('exact depth-dependent noise floor certifies the easy regime only under the declared architecture', () => {
  const r = certify(fixture);
  assert.equal(r.exactStatus, 'certified-easy');
  assert.equal(r.hardnessCertified, false);
  const hardLooking = certify({ ...fixture, squeezingVarianceDenominator: 100000000 });
  assert.equal(hardLooking.exactStatus, 'not-certified');
  assert.equal(hardLooking.hardnessCertified, false);
  assert.throws(() => certify({ ...fixture, completeStages: 49 }), /model/);
});
test('uniform detector threshold alone is exact even at arbitrarily small squeezing variance', () => {
  const r = certify({
    ...fixture,
    squeezingVarianceDenominator: Number.MAX_SAFE_INTEGER,
    homodyneEfficiencyNumerator: 52,
    homodyneEfficiencyDenominator: 53,
  });
  assert.equal(r.detectorNoiseAloneCertified, true);
  assert.equal(r.exactStatus, 'certified-easy');
  assert.deepEqual(r.detectorEfficiencyAllSqueezingThreshold, {
    numerator: '52',
    denominator: '53',
  });
  const outside = certify({
    ...fixture,
    squeezingVarianceDenominator: Number.MAX_SAFE_INTEGER,
    homodyneEfficiencyNumerator: 105,
    homodyneEfficiencyDenominator: 106,
    approximateTvdBudget: { numerator: 1, denominator: 10 },
  });
  assert.equal(outside.approximateStatus, 'outside-ideal-detection-theorem');
});
test('approximate theorem admits a near-boundary ideal-detection model, but not an unsupported tiny TVD', () => {
  const p = {
    ...fixture,
    modes: 2,
    completeStages: 1,
    squeezingVarianceDenominator: 5,
    approximateTvdBudget: { numerator: 4, denominator: 100 },
  };
  const r = certify(p);
  assert.equal(r.exactStatus, 'not-certified');
  assert.equal(r.approximateStatus, 'certified-easy');
  const e = certify({ ...p, approximateTvdBudget: { numerator: 1, denominator: 100 } });
  assert.equal(e.approximateStatus, 'not-certified');
  assert.equal(certify({ ...p, maxPowerBits: 1 }).approximateStatus, 'budget-exceeded');
});
test('direct algebraic reference verifies 80 finite classification and detector monotonicity cases', () => {
  const b = 5 / 4 + ((3 - Math.sqrt(5)) * (4 - Math.sqrt(13))) / 2;
  for (let i = 0; i < 80; i++) {
    const p = {
      ...fixture,
      modes: 2 + 2 * i,
      completeStages: 1 + 2 * i,
      squeezingVarianceDenominator: 1 + 7 * i,
      homodyneEfficiencyNumerator: 100 + i,
      homodyneEfficiencyDenominator: 101 + i,
    };
    const a = certify(p),
      v =
        (2 * b * p.completeStages + 2) / p.squeezingVarianceDenominator +
        ((p.completeStages + 2) *
          (p.homodyneEfficiencyDenominator - p.homodyneEfficiencyNumerator)) /
          p.homodyneEfficiencyNumerator;
    const lo =
        Number(a.twiceNoiseSpectralFloor.lowerNumerator) /
        Number(a.twiceNoiseSpectralFloor.denominator),
      hi =
        Number(a.twiceNoiseSpectralFloor.upperNumerator) /
        Number(a.twiceNoiseSpectralFloor.denominator);
    assert.ok(Math.abs(lo - v) < 1e-12 && Math.abs(hi - v) < 1e-12);
    if (v > 1 + 1e-12) assert.equal(a.exactStatus, 'certified-easy');
  }
});
