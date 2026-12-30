import { createHash } from 'node:crypto';
import { boundedComplexRational, type GaussianRational } from './bounded-complex-rational.js';
import type {
  certifyExactHermitianPsdFactor,
  ExactHermitianPsdFactorRequest,
} from './exact-hermitian-psd-factor.js';
export type ExactHermitianPsdFactorReport = ReturnType<typeof certifyExactHermitianPsdFactor>;
/** Replay positive semidefiniteness directly from the exact triangular
 * factor and nonnegative diagonal, without Schur elimination. */
export function verifyExactHermitianPsdFactor(
  input: ExactHermitianPsdFactorRequest,
  claimed: ExactHermitianPsdFactorReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    n = r.matrix.length,
    b = r.maxIntegerBits;
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    n > 64 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096 ||
    r.matrix.some((row) => row.length !== n)
  )
    throw new RangeError('Invalid Hermitian PSD replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    A = boundedComplexRational(b),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    f = (x: { numerator: string; denominator: string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    eq = (a: GaussianRational, x: GaussianRational) =>
      a.re.n === x.re.n && a.re.d === x.re.d && a.im.n === x.im.n && a.im.d === x.im.d,
    zero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n;
  if (
    c.unitLowerFactor.length !== n ||
    c.unitLowerFactor.some((row) => row.length !== n) ||
    c.nonnegativeDiagonal.length !== n
  )
    return mismatch('factor dimensions differ');
  try {
    const M = r.matrix.map((row) => row.map(A.pc)),
      L = c.unitLowerFactor.map((row) => row.map(A.pc)),
      D = c.nonnegativeDiagonal.map(f);
    if (
      D.some((x) => x.n < 0n) ||
      L.some((row, i) => row.some((x, j) => (j === i ? !eq(x, A.one) : j > i && !zero(x))))
    )
      return mismatch('factor not unit lower triangular or diagonal negative');
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        let sum = A.zero;
        for (let k = 0; k <= Math.min(i, j); k++)
          if (D[k]!.n !== 0n && !zero(L[i]![k]!) && !zero(L[j]![k]!))
            sum = A.cadd(sum, A.cscale(A.cmul(L[i]![k]!, A.conj(L[j]![k]!)), D[k]!.n, D[k]!.d));
        if (!eq(sum, M[i]![j]!))
          return mismatch('factor does not reproduce claimed Hermitian matrix');
      }
    const digest = createHash('sha256')
        .update(JSON.stringify([r, c.unitLowerFactor, c.nonnegativeDiagonal]))
        .digest('hex'),
      rank = D.filter((x) => x.n > 0n).length;
    if (c.modelDigest !== digest || c.dimension !== n || c.rank !== rank)
      return mismatch('PSD witness identity or rank differs');
    return {
      status: 'verified-exact-Hermitian-PSD-factor' as const,
      certificate: { modelDigest: digest, rank, dimension: n },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Hermitian-PSD-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
