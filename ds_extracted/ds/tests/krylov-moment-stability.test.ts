import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyKrylovMomentStability } from '../src/research/krylov-moment-stability.js';
import { certifyKrylovChebyshevMoments } from '../src/research/krylov-chebyshev-moment-certificate.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const nominal = { basisSize: 2, moments: [f(1), f(0), f(0), f(0)], maxRationalBits: 256 };
test('shared-moment coefficients yield exact robust conditioning bound and all corner moments retain necessary positivity', () => {
  const r = certifyKrylovMomentStability({
    nominal,
    momentHalfWidths: [f(0), f(1, 100), f(1, 100), f(1, 100)],
    minimumOverlapEigenvalue: f(2, 5),
  });
  assert.equal(r.status, 'uniform-moment-box-certified');
  assert.deepEqual(r.checks?.overlap.entrywiseRowNormUpper, f(3, 200));
  for (let mask = 0; mask < 8; mask++) {
    const e = certifyKrylovChebyshevMoments({
      ...nominal,
      moments: [f(1), ...Array.from({ length: 3 }, (_, i) => f(mask & (1 << i) ? 1 : -1, 100))],
    });
    assert.equal(e.status, 'necessary-moment-positivity-certified');
  }
});
test('rank deficiency and overambitious uniform floor remain explicitly uncertified, not repaired by eigenvalue clipping', () => {
  const r = certifyKrylovMomentStability({
    nominal,
    momentHalfWidths: [f(0), f(1, 100), f(1, 100), f(1, 100)],
    minimumOverlapEigenvalue: f(3, 5),
  });
  assert.equal(r.status, 'uniform-moment-box-not-certified');
  assert.equal(r.checks?.overlap.verified, false);
  const singular = certifyKrylovMomentStability({
    nominal: { ...nominal, moments: [f(1), f(1), f(1), f(1)] },
    momentHalfWidths: [f(0), f(1, 100), f(1, 100), f(1, 100)],
    minimumOverlapEigenvalue: f(0),
  });
  assert.equal(singular.status, 'uniform-moment-box-not-certified');
  assert.throws(
    () =>
      certifyKrylovMomentStability({
        nominal,
        momentHalfWidths: [f(1, 100), f(0), f(0), f(0)],
        minimumOverlapEigenvalue: f(0),
      }),
    /normalized/,
  );
});
