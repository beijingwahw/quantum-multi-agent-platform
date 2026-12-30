import { createHash } from 'node:crypto';
import { createQuadraticFiniteField } from './quadratic-finite-field.js';
import type {
  certifyQuadraticHermitianDualContainment,
  QuadraticHermitianDualContainmentRequest,
} from './quadratic-hermitian-dual-containment.js';
export type QuadraticHermitianDualContainmentReport = ReturnType<
  typeof certifyQuadraticHermitianDualContainment
>;
/** Independently verify complete Hermitian dual basis through rank,
 * orthogonality and dual self-orthogonality, using forward elimination. */
export function verifyQuadraticHermitianDualContainment(
  input: QuadraticHermitianDualContainmentRequest,
  claimed: QuadraticHermitianDualContainmentReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    F = createQuadraticFiniteField(r.field),
    n = r.generator[0]?.length ?? 0,
    k = r.generator.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    !safe(n, 1, 128) ||
    !safe(k, 1, n) ||
    r.generator.some((row) => row.length !== n || row.some((x) => !safe(x, 0, F.size - 1)))
  )
    throw new RangeError('Invalid quadratic containment replay');
  const c = p.certificate,
    dual = c.hermitianDualBasis,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  function rank(rows: ReadonlyArray<readonly number[]>) {
    const A = rows.map((v) => [...v]);
    let i = 0;
    for (let j = 0; j < n && i < A.length; j++) {
      let u = i;
      while (u < A.length && A[u]![j] === 0) u++;
      if (u === A.length) continue;
      [A[i], A[u]] = [A[u]!, A[i]!];
      const row = A[i]!,
        inverse = F.inverse(row[j]!);
      for (let s = i + 1; s < A.length; s++) {
        const dst = A[s]!,
          scale = F.multiply(dst[j]!, inverse);
        if (scale !== 0)
          for (let t = j; t < n; t++) dst[t] = F.subtract(dst[t]!, F.multiply(scale, row[t]!));
      }
      i++;
    }
    return i;
  }
  if (rank(r.generator) !== k) throw new RangeError('Quadratic generator rank deficient');
  if (
    dual.length !== n - k ||
    dual.some((row) => row.length !== n || row.some((x) => !safe(x, 0, F.size - 1))) ||
    rank(dual) !== n - k ||
    dual.some((v) => r.generator.some((g) => F.hermitianInnerProduct(v, g) !== 0))
  )
    return mismatch('quadratic Hermitian dual basis not complete');
  const contained = dual.every((v) => dual.every((w) => F.hermitianInnerProduct(v, w) === 0)),
    augmentedRank = rank([...r.generator, ...dual]),
    digest = createHash('sha256')
      .update(JSON.stringify([r, dual, augmentedRank]))
      .digest('hex');
  if (
    contained !== (augmentedRank === k) ||
    JSON.stringify([
      c.modelDigest,
      c.length,
      c.classicalDimension,
      c.quantumAlphabet,
      c.augmentedRank,
      c.hermitianDualContaining,
      c.quantumDimension,
      c.quantumDistanceEstablished,
    ]) !==
      JSON.stringify([
        digest,
        n,
        k,
        F.prime,
        augmentedRank,
        contained,
        contained ? 2 * k - n : null,
        false,
      ])
  )
    return mismatch('quadratic Hermitian containment proof mismatch');
  return {
    status: 'verified-quadratic-Hermitian-dual-containment' as const,
    certificate: {
      modelDigest: digest,
      hermitianDualContaining: contained,
      quantumDimension: contained ? 2 * k - n : null,
      quantumDistanceEstablished: false as const,
    },
  };
}
