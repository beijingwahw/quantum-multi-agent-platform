import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectCommonAffineEncodingMenu,
  type CommonAffineEncodingMenuRequest,
} from '../src/core/qpu/common-affine-encoding-menu.js';
import { verifyCommonAffineEncodingMenu } from '../src/core/qpu/common-affine-encoding-menu-replay.js';
const c = (realNumerator: number) => ({ realNumerator, imaginaryNumerator: 0, denominator: 1 });
const f = (numerator: number, denominator: number) => ({ numerator, denominator });
const base = [
  [c(0), c(0)],
  [c(1), c(0)],
  [c(0), c(1)],
  [c(1), c(1)],
];
const r: CommonAffineEncodingMenuRequest = {
  common: {
    inputBits: 2,
    targets: [[c(1)], [c(-1)], [c(-1)], [c(1)]],
    maxRationalBits: 1024,
    maxRankWork: 100000,
    positiveWordWeights: [f(1, 2), f(1, 6), f(1, 6), f(1, 6)],
    maximumWeightedMSEByTarget: [f(4, 5)],
    maxIndependentRankWork: 100000,
    maxLeastSquaresWork: 100000,
  },
  candidates: [
    {
      id: 'hidden-joint',
      inputEncoding: [...base.map((row, i) => [...row, c(i === 3 ? 1 : 0)])],
      declaredPreparationTicks: 1,
    },
    { id: 'constant', inputEncoding: base.map(() => [c(1)]), declaredPreparationTicks: 2 },
    { id: 'additive', inputEncoding: base, declaredPreparationTicks: 4 },
    { id: 'slow', inputEncoding: base, declaredPreparationTicks: 5 },
  ],
  maximumFeatureCoordinates: 3,
  maximumEncodingDegree: 1,
  maximumPreparationTicks: 4,
  maximumWalshWorkPerCandidate: 100000,
  maximumIndependentWalshWorkPerCandidate: 100000,
  maximumIndependentFitWorkPerCandidate: 100000,
  maximumAggregateDeclaredWork: 2400000,
};
test('finite encoding menu rejects concealed joint features and insufficient weighted error before declared cost ranking', () => {
  const p = selectCommonAffineEncodingMenu(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedId, 'additive');
  assert.deepEqual(
    p.certificate.rows.map((x) => x.rejection),
    [
      'declared-input-preparation-degree-exceeded',
      'minimum-weighted-target-error-cap-violated',
      null,
      'declared-feature-or-preparation-cap',
    ],
  );
  assert.equal(
    verifyCommonAffineEncodingMenu(r, p).status,
    'verified-declared-common-affine-encoding-menu-replay',
  );
  const joint = { ...r, maximumEncodingDegree: 2 };
  assert.equal(selectCommonAffineEncodingMenu(joint).certificate?.selectedId, 'hidden-joint');
  const bad = structuredClone(p);
  bad.certificate.selectedId = 'hidden-joint';
  assert.equal(verifyCommonAffineEncodingMenu(r, bad).status, 'proof-mismatch');
});
