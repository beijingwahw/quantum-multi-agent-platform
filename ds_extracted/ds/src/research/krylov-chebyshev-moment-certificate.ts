import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface KrylovChebyshevMomentRequest {
  readonly basisSize: number;
  /** Exact E[T_k(X)] for k=0..2M-1, with declared normalized X in [-1,1]. */
  readonly moments: ReadonlyArray<{
    readonly numerator: number | string;
    readonly denominator: number | string;
  }>;
  readonly maxRationalBits: number;
}
/** Build overlap/projected H from the same independent Chebyshev moments.
 * Test exact PSD of S±K, necessary for a normalized spectral measure on
 * [-1,1]. No noisy eigenvalue clipping or inferred spectral density. */
export function certifyKrylovChebyshevMoments(r: KrylovChebyshevMomentRequest) {
  const m = r.basisSize;
  if (!Number.isSafeInteger(m) || m < 1 || m > 32 || r.moments.length !== 2 * m)
    throw new RangeError('Invalid bounded Chebyshev moment population');
  const a = boundedComplexRational(r.maxRationalBits),
    one = a.f(1n);
  const moments = r.moments.map((x) => {
    const v = a.pc({
      realNumerator: x.numerator,
      imaginaryNumerator: 0,
      denominator: x.denominator,
    }).re;
    if (v.n < -v.d || v.n > v.d) throw new RangeError('Chebyshev moments must be in [-1,1]');
    return v;
  });
  if (a.sub(moments[0]!, one).n !== 0n)
    throw new RangeError('Normalized zeroth Chebyshev moment must equal one');
  const avg = (x: SignedRational, y: SignedRational) => a.scale(a.add(x, y), 1n, 2n);
  const xMoment = (k: number) => avg(moments[k + 1]!, moments[Math.abs(k - 1)]!);
  const S = Array.from({ length: m }, (_, i) =>
    Array.from({ length: m }, (_, j) => avg(moments[i + j]!, moments[Math.abs(i - j)]!)),
  );
  const K = Array.from({ length: m }, (_, i) =>
    Array.from({ length: m }, (_, j) => avg(xMoment(i + j), xMoment(Math.abs(i - j)))),
  );
  const psd = (matrix: SignedRational[][]) => {
    const x = matrix.map((row) => [...row]);
    let rank = 0;
    const pivots = [];
    for (let k = 0; k < m; k++) {
      const pivot = x[k]![k]!;
      pivots.push(serializeSignedRational(pivot));
      if (pivot.n < 0n)
        return {
          positiveSemidefinite: false,
          rank: null,
          pivots,
          witness: {
            kind: 'negative-pivot' as const,
            index: k,
            value: serializeSignedRational(pivot),
          },
        };
      if (pivot.n === 0n) {
        const j = x[k]!.findIndex((v, i) => i > k && v.n !== 0n);
        if (j >= 0)
          return {
            positiveSemidefinite: false,
            rank: null,
            pivots,
            witness: {
              kind: 'zero-pivot-nonzero-row' as const,
              index: k,
              other: j,
              value: serializeSignedRational(x[k]![j]!),
            },
          };
        continue;
      }
      rank++;
      for (let i = k + 1; i < m; i++)
        for (let j = k + 1; j < m; j++)
          x[i]![j] = a.sub(x[i]![j]!, a.scale(a.mul(x[i]![k]!, x[k]![j]!), pivot.d, pivot.n));
    }
    return { positiveSemidefinite: true, rank, pivots, witness: null };
  };
  const overlap = psd(S),
    plus = psd(S.map((row, i) => row.map((v, j) => a.add(v, K[i]![j]!)))),
    minus = psd(S.map((row, i) => row.map((v, j) => a.sub(v, K[i]![j]!))));
  return {
    status:
      overlap.positiveSemidefinite && plus.positiveSemidefinite && minus.positiveSemidefinite
        ? ('necessary-moment-positivity-certified' as const)
        : ('inconsistent-bounded-moments' as const),
    overlap: S.map((row) => row.map(serializeSignedRational)),
    projectedHamiltonian: K.map((row) => row.map(serializeSignedRational)),
    checks: { overlap, plus, minus },
    scope: 'exact-normalized-spectral-moment-necessity-not-noisy-spectral-inference' as const,
  };
}
