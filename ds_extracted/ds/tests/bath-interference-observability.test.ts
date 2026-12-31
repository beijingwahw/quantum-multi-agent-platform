import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyBathInterferenceObservability as certify,
  type BathInterferenceRequest,
} from '../src/research/bath-interference-observability.js';

const fixture: BathInterferenceRequest = {
  contextId: 'signed-diamond',
  hoppingNumerators: [
    [0, 0, 1, 1],
    [0, 0, 1, -1],
    [1, 1, 0, 0],
    [1, -1, 0, 0],
  ],
  denominator: 1,
  source: 2,
  upperArm: 0,
  lowerArm: 1,
  candidateGates: [
    { site: 2, shiftNumerator: 1 },
    { site: 3, shiftNumerator: 2 },
    { site: 0, shiftNumerator: 1 },
    { site: 3, shiftNumerator: 0 },
  ],
  maxIntegerBits: 256,
  maxMultiplyAdds: 10000,
};
test('destructive interference persists at every bare order but a rank-one hub shift reveals transfer', () => {
  const r = certify(fixture);
  assert.equal(r.baseline.structuralBlindnessCertified, true);
  assert.equal(r.baseline.interarm, null);
  assert.equal(r.baseline.sourceReachesBoth, true);
  assert.equal(r.candidates[0]!.predictedRestoration, false);
  assert.deepEqual(r.candidates.find((g) => g.site === 2)!.interarm, {
    order: 3,
    numerator: '1',
    denominator: '1',
  });
  assert.deepEqual(r.candidates.find((g) => g.site === 3 && g.shiftNumerator === 2)!.interarm, {
    order: 3,
    numerator: '-2',
    denominator: '1',
  });
  assert.equal(
    r.candidates.find((g) => g.site === 3 && g.shiftNumerator === 2)!
      .realHarmonicCompleteSpectrumCriterionApplies,
    true,
  );
});
test('non-adjacent source reach is distinguished from applicability of complete spectrum theorem', () => {
  const m = [
    [0, 1, 0, 0],
    [1, 0, 1, 0],
    [0, 1, 0, 1],
    [0, 0, 1, 0],
  ];
  const r = certify({
    ...fixture,
    hoppingNumerators: m,
    source: 3,
    upperArm: 0,
    lowerArm: 1,
    candidateGates: [],
  });
  assert.equal(r.baseline.interarm?.order, 1);
  assert.equal(r.baseline.sourceReachesBoth, true);
  assert.equal(r.baseline.sourceAdjacentBoth, false);
  assert.equal(r.baseline.realHarmonicCompleteSpectrumCriterionApplies, false);
});
test('absent source reach never mislabeled as separately matched theorem certificate; exact work budgets fail closed', () => {
  const r = certify({
    ...fixture,
    hoppingNumerators: [
      [0, 0, 1, 0],
      [0, 0, 0, 1],
      [1, 0, 0, 0],
      [0, 1, 0, 0],
    ],
    candidateGates: [],
  });
  assert.equal(r.baseline.interarm, null);
  assert.equal(r.baseline.sourceReachesBoth, false);
  assert.equal(r.baseline.structuralBlindnessCertified, false);
  assert.throws(() => certify({ ...fixture, maxMultiplyAdds: 1 }), /multiply-add budget/);
  assert.throws(() => certify({ ...fixture, maxIntegerBits: 1 }), /integer budget/);
  assert.throws(
    () =>
      certify({
        ...fixture,
        hoppingNumerators: [
          [0, 1, 0],
          [0, 0, 0],
          [0, 0, 0],
        ],
        candidateGates: [],
      }),
    /symmetric/,
  );
});
test('rational scaling is retained and candidate order does not change identity', () => {
  const a = certify({ ...fixture, denominator: 2 });
  assert.deepEqual(a.candidates.find((g) => g.site === 2)!.interarm, {
    order: 3,
    numerator: '1',
    denominator: '8',
  });
  assert.equal(
    a.contextDigest,
    certify({ ...fixture, denominator: 2, candidateGates: [...fixture.candidateGates].reverse() })
      .contextDigest,
  );
  assert.notEqual(a.contextDigest, certify(fixture).contextDigest);
});
