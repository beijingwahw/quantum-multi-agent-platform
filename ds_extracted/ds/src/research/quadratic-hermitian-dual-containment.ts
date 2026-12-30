import { createHash } from 'node:crypto';
import {
  createQuadraticFiniteField,
  type QuadraticFiniteFieldRequest,
} from './quadratic-finite-field.js';
export interface QuadraticHermitianDualContainmentRequest {
  readonly field: QuadraticFiniteFieldRequest;
  readonly generator: ReadonlyArray<readonly number[]>;
}
/** Exact Hermitian dual containment in a general prime quadratic field.
 * Derive basis by conjugated nullspace, verify orthogonality and augmented
 * generator rank. Quantum dimension only; no distance claim. */
export function certifyQuadraticHermitianDualContainment(
  input: QuadraticHermitianDualContainmentRequest,
) {
  const r = structuredClone(input),
    F = createQuadraticFiniteField(r.field),
    n = r.generator[0]?.length ?? 0,
    k = r.generator.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    !safe(k, 1, n) ||
    r.generator.some((row) => row.length !== n || row.some((x) => !safe(x, 0, F.size - 1)))
  )
    throw new RangeError('Invalid quadratic Hermitian generator');
  function reduce(rows: ReadonlyArray<readonly number[]>) {
    const A = rows.map((row) => [...row]),
      pivots: number[] = [];
    let i = 0;
    for (let j = 0; j < n && i < A.length; j++) {
      let u = i;
      while (u < A.length && A[u]![j] === 0) u++;
      if (u === A.length) continue;
      [A[i], A[u]] = [A[u]!, A[i]!];
      const row = A[i]!,
        inv = F.inverse(row[j]!);
      for (let t = j; t < n; t++) row[t] = F.multiply(row[t]!, inv);
      for (let s = 0; s < A.length; s++) {
        if (s === i) continue;
        const dst = A[s]!,
          a = dst[j]!;
        if (a !== 0)
          for (let t = j; t < n; t++) dst[t] = F.subtract(dst[t]!, F.multiply(a, row[t]!));
      }
      pivots.push(j);
      i++;
    }
    return { rank: i, A, pivots };
  }
  if (reduce(r.generator).rank !== k)
    throw new RangeError('Quadratic generator row rank deficient');
  const H = reduce(r.generator.map((v) => v.map(F.conjugate))),
    P = new Set(H.pivots),
    dual = Array.from({ length: n }, (_, i) => i)
      .filter((j) => !P.has(j))
      .map((j) => {
        const v = Array<number>(n).fill(0);
        v[j] = 1;
        for (const [i, col] of H.pivots.entries()) v[col] = F.negate(H.A[i]![j]!);
        return v;
      });
  if (
    dual.length !== n - k ||
    dual.some((v) => r.generator.some((g) => F.hermitianInnerProduct(v, g) !== 0))
  )
    throw new Error('Quadratic Hermitian dual invariant');
  const augmentedRank = reduce([...r.generator, ...dual]).rank,
    contained = augmentedRank === k;
  return {
    status: contained
      ? ('certified-quadratic-Hermitian-dual-containment' as const)
      : ('certified-quadratic-not-Hermitian-dual-containing' as const),
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, dual, augmentedRank]))
        .digest('hex'),
      length: n,
      classicalDimension: k,
      quantumAlphabet: F.prime,
      hermitianDualBasis: dual,
      augmentedRank,
      hermitianDualContaining: contained,
      quantumDimension: contained ? 2 * k - n : null,
      quantumDistanceEstablished: false as const,
    },
  };
}
