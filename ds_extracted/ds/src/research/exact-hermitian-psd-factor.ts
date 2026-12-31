import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type GaussianRational,
  type GaussianRationalInput,
  type SignedRational,
} from './bounded-complex-rational.js';
export interface ExactHermitianPsdFactorRequest {
  readonly matrix: ReadonlyArray<readonly GaussianRationalInput[]>;
  readonly maxIntegerBits: number;
}
/** Exact positive-semidefinite factorization for rational complex Hermitian
 * matrices. Zero pivots must have zero remaining column; negative pivots
 * reject. The factor witness uses no square roots. */
export function certifyExactHermitianPsdFactor(input: ExactHermitianPsdFactorRequest) {
  const r = structuredClone(input),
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
    throw new RangeError('Invalid bounded Hermitian PSD request');
  const A = boundedComplexRational(b),
    scope = 'exact-Gaussian-rational-Hermitian-PSD-LDL-witness' as const,
    eq = (a: GaussianRational, x: GaussianRational) =>
      a.re.n === x.re.n && a.re.d === x.re.d && a.im.n === x.im.n && a.im.d === x.im.d,
    zero = (v: GaussianRational) => v.re.n === 0n && v.im.n === 0n,
    sub = (a: GaussianRational, x: GaussianRational) => A.cadd(a, A.cscale(x, -1n));
  try {
    const M = r.matrix.map((row) => row.map(A.pc));
    if (M.some((row, i) => row.some((x, j) => !eq(x, A.conj(M[j]![i]!)))))
      return { status: 'matrix-not-Hermitian' as const, scope, certificate: null };
    const S = M.map((row) => [...row]),
      L = Array.from({ length: n }, (_, i) =>
        Array.from({ length: n }, (_, j) => (i === j ? A.one : A.zero)),
      ),
      D: SignedRational[] = [];
    for (let k = 0; k < n; k++) {
      const pivot = S[k]![k]!;
      if (pivot.im.n !== 0n) throw new Error('Hermitian Schur pivot not real');
      if (pivot.re.n < 0n)
        return { status: 'matrix-not-positive-semidefinite' as const, scope, certificate: null };
      if (pivot.re.n === 0n) {
        if (S.slice(k + 1).some((row) => !zero(row[k]!)))
          return { status: 'matrix-not-positive-semidefinite' as const, scope, certificate: null };
        D.push(pivot.re);
        continue;
      }
      D.push(pivot.re);
      const indices = [];
      for (let i = k + 1; i < n; i++)
        if (!zero(S[i]![k]!)) {
          L[i]![k] = A.cscale(S[i]![k]!, pivot.re.d, pivot.re.n);
          indices.push(i);
        }
      for (const i of indices)
        for (const j of indices)
          S[i]![j] = sub(
            S[i]![j]!,
            A.cscale(A.cmul(L[i]![k]!, A.conj(L[j]![k]!)), pivot.re.n, pivot.re.d),
          );
    }
    const factor = L.map((row) => row.map(A.serialize)),
      diagonal = D.map(serializeSignedRational);
    return {
      status: 'certified-exact-Hermitian-PSD-factor' as const,
      scope,
      certificate: {
        modelDigest: createHash('sha256')
          .update(JSON.stringify([r, factor, diagonal]))
          .digest('hex'),
        dimension: n,
        rank: D.filter((x) => x.n > 0n).length,
        unitLowerFactor: factor,
        nonnegativeDiagonal: diagonal,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Hermitian-PSD-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
