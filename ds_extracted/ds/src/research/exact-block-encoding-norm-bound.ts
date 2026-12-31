import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ExactBlockEncodingNormBoundRequest {
  readonly matrix: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly normalization: Fraction;
  readonly maxIntegerBits: number;
}
/** Exact finite spectral-norm bound by Hermitian PSD witness
 * alpha² I-A†A=L D L†, with nonnegative exact rational diagonal.
 * This checks a necessary block-encoding normalization condition, not
 * existence/cost of a specific physical block-encoding implementation. */
export function certifyExactBlockEncodingNormBound(input: ExactBlockEncodingNormBoundRequest) {
  const r = structuredClone(input),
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
    throw new RangeError('Invalid exact block norm request');
  const scope =
      'exact-Gaussian-rational-block-encoding-spectral-normalization-PSD-witness' as const,
    A = boundedComplexRational(b),
    alpha = A.pc({
      realNumerator: r.normalization.numerator,
      imaginaryNumerator: '0',
      denominator: r.normalization.denominator,
    }).re,
    zero = (x: GaussianRational) => x.re.n === 0n && x.im.n === 0n,
    sub = (x: GaussianRational, y: GaussianRational) => A.cadd(x, A.cscale(y, -1n)),
    eq = (x: GaussianRational, y: GaussianRational) =>
      x.re.n === y.re.n && x.re.d === y.re.d && x.im.n === y.im.n && x.im.d === y.im.d;
  if (alpha.n <= 0n) throw new RangeError('Nonpositive normalization factor');
  try {
    const M = r.matrix.map((row) => row.map(A.pc)),
      alpha2 = A.mul(alpha, alpha),
      Gram = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) =>
          i === j ? A.cscale(A.one, alpha2.n, alpha2.d) : A.zero,
        ),
      );
    for (const row of M) {
      const support = row.map((x, j) => (zero(x) ? -1 : j)).filter((x) => x >= 0);
      for (const i of support)
        for (const j of support) Gram[i]![j] = sub(Gram[i]![j]!, A.cmul(A.conj(row[i]!), row[j]!));
    }
    const Schur = Gram.map((row) => [...row]),
      L = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => (i === j ? A.one : A.zero)),
      ),
      D: SignedRational[] = [];
    for (let k = 0; k < n; k++) {
      const pivot = Schur[k]![k]!;
      if (pivot.im.n !== 0n) throw new Error('PSD pivot not real');
      if (pivot.re.n < 0n)
        return {
          status: 'certified-normalization-not-sufficient' as const,
          scope,
          certificate: null,
          obstruction: { pivot: k, kind: 'negative-pivot' as const },
        };
      if (pivot.re.n === 0n) {
        if (Schur.slice(k + 1).some((row) => !zero(row[k]!)))
          return {
            status: 'certified-normalization-not-sufficient' as const,
            scope,
            certificate: null,
            obstruction: { pivot: k, kind: 'zero-pivot-nonzero-column' as const },
          };
        D.push(pivot.re);
        continue;
      }
      D.push(pivot.re);
      const nonzero = [];
      for (let i = k + 1; i < n; i++)
        if (!zero(Schur[i]![k]!)) {
          L[i]![k] = A.cscale(Schur[i]![k]!, pivot.re.d, pivot.re.n);
          nonzero.push(i);
        }
      for (const i of nonzero)
        for (const j of nonzero) {
          const product = A.cscale(A.cmul(L[i]![k]!, A.conj(L[j]![k]!)), pivot.re.n, pivot.re.d);
          Schur[i]![j] = sub(Schur[i]![j]!, product);
        }
    }
    // Exact sparse reconstruction, including all off-diagonal zeros.
    const reconstructed = Array.from({ length: n }, () => Array<GaussianRational>(n).fill(A.zero));
    for (const [k, d] of D.entries()) {
      if (d.n === 0n) continue;
      const indices = Array.from({ length: n - k }, (_, i) => i + k).filter(
        (i) => !zero(L[i]![k]!),
      );
      for (const i of indices)
        for (const j of indices)
          reconstructed[i]![j] = A.cadd(
            reconstructed[i]![j]!,
            A.cscale(A.cmul(L[i]![k]!, A.conj(L[j]![k]!)), d.n, d.d),
          );
    }
    if (reconstructed.some((row, i) => row.some((x, j) => !eq(x, Gram[i]![j]!))))
      throw new Error('PSD factorization identity failed');
    const factor = L.map((row) => row.map(A.serialize)),
      diagonal = D.map(serializeSignedRational);
    return {
      status: 'certified-exact-block-encoding-norm-bound' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, factor, diagonal]))
          .digest('hex'),
        rows: m,
        columns: n,
        normalizationSquared: serializeSignedRational(alpha2),
        unitLowerFactor: factor,
        nonnegativeDiagonal: diagonal,
        spectralNormAtMostNormalization: true as const,
        blockEncodingCircuitConstructed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return { status: 'block-norm-integer-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
