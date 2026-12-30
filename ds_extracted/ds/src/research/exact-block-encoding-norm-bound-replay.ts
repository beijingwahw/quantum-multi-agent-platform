import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
} from './bounded-complex-rational.js';
import type {
  certifyExactBlockEncodingNormBound,
  ExactBlockEncodingNormBoundRequest,
} from './exact-block-encoding-norm-bound.js';
export type ExactBlockEncodingNormBoundReport = ReturnType<
  typeof certifyExactBlockEncodingNormBound
>;
/** Independently verify a supplied triangular LDL* witness by direct
 * column Gram inner products and factor reconstruction. No elimination
 * from the producer is reused. */
export function verifyExactBlockEncodingNormBound(
  input: ExactBlockEncodingNormBoundRequest,
  claimed: ExactBlockEncodingNormBoundReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    m = r.matrix.length,
    n = r.matrix[0]?.length ?? 0,
    b = r.maxIntegerBits,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(m, 1, 128) ||
    !safe(n, 1, 128) ||
    !safe(b, 1, 4096) ||
    r.matrix.some((row) => row.length !== n)
  )
    throw new RangeError('Invalid block norm replay');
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
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d,
    zero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n,
    alpha = f(r.normalization);
  if (alpha.n <= 0n) throw new RangeError('Nonpositive norm bound');
  if (
    c.unitLowerFactor.length !== n ||
    c.unitLowerFactor.some((row) => row.length !== n) ||
    c.nonnegativeDiagonal.length !== n
  )
    return mismatch('factor shape mismatch');
  try {
    const M = r.matrix.map((row) => row.map(A.pc)),
      L = c.unitLowerFactor.map((row) => row.map(A.pc)),
      D = c.nonnegativeDiagonal.map(f),
      a2 = A.mul(alpha, alpha),
      columns = Array.from({ length: n }, (_, i) => M.map((row) => row[i]!));
    if (
      D.some((x) => x.n < 0n) ||
      L.some((row, i) => row.some((v, j) => (i === j ? !eq(v, A.one) : j > i && !zero(v))))
    )
      return mismatch('factor is not unit lower triangular/nonnegative');
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const gram = A.cadd(
          i === j ? A.cscale(A.one, a2.n, a2.d) : A.zero,
          A.cscale(A.dot(columns[i]!, columns[j]!), -1n),
        );
        let q = A.zero;
        for (let k = 0; k <= Math.min(i, j); k++)
          if (!zero(L[i]![k]!) && !zero(L[j]![k]!) && D[k]!.n !== 0n)
            q = A.cadd(q, A.cscale(A.cmul(L[i]![k]!, A.conj(L[j]![k]!)), D[k]!.n, D[k]!.d));
        if (!eq(q, gram))
          return mismatch('LDL factor does not reproduce spectral norm Gram matrix');
      }
    const digest = createHash('sha256')
      .update(JSON.stringify([r, c.unitLowerFactor, c.nonnegativeDiagonal]))
      .digest('hex');
    if (
      JSON.stringify([
        c.modelDigest,
        c.rows,
        c.columns,
        c.normalizationSquared,
        c.spectralNormAtMostNormalization,
        c.blockEncodingCircuitConstructed,
      ]) !== JSON.stringify([digest, m, n, serializeSignedRational(a2), true, false])
    )
      return mismatch('norm certificate identity mismatch');
    return {
      status: 'verified-exact-block-encoding-norm-bound' as const,
      certificate: {
        modelDigest: digest,
        spectralNormAtMostNormalization: true as const,
        blockEncodingCircuitConstructed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'block-norm-replay-integer-budget-exhausted' as const, certificate: null };
    throw e;
  }
}
