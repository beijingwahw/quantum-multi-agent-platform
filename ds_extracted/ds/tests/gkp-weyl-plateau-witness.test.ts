import test from 'node:test';
import assert from 'node:assert/strict';
import { certifyGkpWeylPlateau as certify } from '../src/research/gkp-weyl-plateau-witness.js';
const theta = { lower: 1, upper: 1, denominator: 1, failureNumerator: 0, failureDenominator: 1 };
const box = {
  realLower: 6,
  realUpper: 7,
  imagLower: -1,
  imagUpper: 1,
  denominator: 10,
  failureNumerator: 1,
  failureDenominator: 100,
};
const base = {
  contextId: 'GKP',
  thetaAOverPi: theta,
  thetaBOverPi: theta,
  first: box,
  second: box,
};
test('two conservative modulus lower bounds above one certify non-Gaussian NPT entanglement at exact pi', () => {
  const result = certify(base);
  assert.equal(result.status, 'certified');
  assert.equal(result.nptCertified, true);
  assert.equal(result.nonGaussianCertified, true);
  assert.deepEqual(result.jointConfidenceLower, { numerator: '49', denominator: '50' });
  const general = certify({
    ...base,
    thetaAOverPi: { ...theta, lower: 3, upper: 4, denominator: 5 },
    thetaBOverPi: { ...theta, lower: 3, upper: 4, denominator: 5 },
  });
  assert.equal(general.entanglementCertified, true);
  assert.equal(general.nptCertified, false);
});
test('strict exact radical comparison distinguishes equality and uncertain phase-range boundaries', () => {
  const half = { ...box, realLower: 5, realUpper: 6 };
  assert.equal(certify({ ...base, first: half, second: half }).status, 'not-certified');
  const outside = { ...theta, lower: 4, upper: 6, denominator: 10 };
  assert.equal(certify({ ...base, thetaAOverPi: outside }).status, 'outside-proved-plateau');
  const origin = { ...box, realLower: -1, realUpper: 1, imagLower: -1, imagUpper: 1 };
  assert.equal(certify({ ...base, first: origin }).status, 'not-certified');
  assert.throws(
    () =>
      certify({
        ...base,
        first: { ...box, realLower: 8, realUpper: 9, imagLower: 8, imagUpper: 9 },
      }),
    /unit disk/,
  );
  assert.equal(
    certify({ ...base, first: { ...box, failureNumerator: 100 } }).status,
    'not-certified',
  );
});
test('64 seeded rational complex boxes agree with independent radical calculations away from equality', () => {
  let seed = 83;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 64; i++) {
    const x = random(8),
      y = random(6),
      z = random(8),
      w = random(6);
    const observed = Math.hypot(x, y) / 10 + Math.hypot(z, w) / 10;
    const result = certify({
      ...base,
      first: { ...box, realLower: x, realUpper: x, imagLower: y, imagUpper: y },
      second: { ...box, realLower: z, realUpper: z, imagLower: w, imagUpper: w },
    });
    if (Math.abs(observed - 1) > 1e-13) assert.equal(result.entanglementCertified, observed > 1);
  }
});
