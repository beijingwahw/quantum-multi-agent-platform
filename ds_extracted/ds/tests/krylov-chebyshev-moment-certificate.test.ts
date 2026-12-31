import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyKrylovChebyshevMoments } from '../src/research/krylov-chebyshev-moment-certificate.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('two exact symmetric eigenvalues have rank-two Chebyshev overlap and bounded projected H', () => {
  // x=±1/2 equal weights: μ0=1, μ1=0, μ2=-1/2, μ3=0, μ4=-1/2, μ5=0.
  const e = certifyKrylovChebyshevMoments({
    basisSize: 3,
    moments: [f(1), f(0), f(-1, 2), f(0), f(-1, 2), f(0)],
    maxRationalBits: 256,
  });
  assert.equal(e.status, 'necessary-moment-positivity-certified');
  assert.equal(e.checks.overlap.rank, 2);
  assert.equal(e.checks.plus.rank, 2);
  assert.equal(e.checks.minus.rank, 2);
  assert.deepEqual(e.overlap[1]?.[1], f(1, 4));
  assert.deepEqual(e.projectedHamiltonian[0]?.[1], f(1, 4));
});
test('individually bounded moments may violate joint spectral positivity; zero-pivot defects fail closed', () => {
  const e = certifyKrylovChebyshevMoments({
    basisSize: 2,
    moments: [f(1), f(1), f(-1), f(0)],
    maxRationalBits: 256,
  });
  assert.equal(e.status, 'inconsistent-bounded-moments');
  assert.equal(e.checks.overlap.positiveSemidefinite, false);
  assert.throws(
    () =>
      certifyKrylovChebyshevMoments({
        basisSize: 2,
        moments: [f(0), f(0), f(0), f(0)],
        maxRationalBits: 256,
      }),
    /zeroth/,
  );
  assert.throws(
    () =>
      certifyKrylovChebyshevMoments({
        basisSize: 2,
        moments: [f(1), f(0), f(2), f(0)],
        maxRationalBits: 256,
      }),
    /\[-1,1\]/,
  );
});
test('64 independently constructed two-point rational spectra satisfy all moment identities and localizing PSD', () => {
  for (let k = 1; k <= 64; k++) {
    // Evaluate T_n(x) numerators using known denominator 64^n.
    const x = (k % 13) - 6,
      y = (k % 9) - 4,
      D = 8n;
    const poly = (a: number) => {
      const v = [1n, BigInt(a)];
      for (let n = 2; n < 8; n++) v.push(2n * BigInt(a) * v[n - 1]! - D * D * v[n - 2]!);
      return v;
    };
    const p = poly(x),
      q = poly(y),
      w = BigInt((k % 5) + 1);
    const moments = p.map((v, n) => ({
      numerator: (w * v + (6n - w) * q[n]!).toString(),
      denominator: (6n * D ** BigInt(n)).toString(),
    }));
    const e = certifyKrylovChebyshevMoments({ basisSize: 4, moments, maxRationalBits: 256 });
    assert.equal(e.status, 'necessary-moment-positivity-certified');
    assert.ok(e.checks.overlap.rank! <= 2);
  }
});
