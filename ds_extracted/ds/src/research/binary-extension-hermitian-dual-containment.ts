import { createHash } from 'node:crypto';
import {
  createBinaryExtensionField,
  type BinaryExtensionFieldRequest,
} from './binary-extension-field.js';
export interface BinaryExtensionHermitianDualContainmentRequest {
  readonly field: BinaryExtensionFieldRequest;
  readonly generator: ReadonlyArray<readonly number[]>;
}
/** Exact Hermitian dual containment via row reduction and rank of the
 * augmented classical generator. No distance enumeration or claim. */
export function certifyBinaryExtensionHermitianDualContainment(
  input: BinaryExtensionHermitianDualContainmentRequest,
) {
  const r = structuredClone(input),
    F = createBinaryExtensionField(r.field),
    n = r.generator[0]?.length ?? 0,
    k = r.generator.length,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h;
  if (
    r.field.degree % 2 !== 0 ||
    !safe(n, 1, 128) ||
    !safe(k, 1, n) ||
    r.generator.some((v) => v.length !== n || v.some((x) => !safe(x, 0, F.size - 1)))
  )
    throw new RangeError('Invalid Hermitian generator');
  function reduce(rows: ReadonlyArray<readonly number[]>) {
    const A = rows.map((v) => [...v]),
      pivots: number[] = [];
    let i = 0;
    for (let j = 0; j < n && i < A.length; j++) {
      let u = i;
      while (u < A.length && A[u]![j] === 0) u++;
      if (u === A.length) continue;
      [A[i], A[u]] = [A[u]!, A[i]!];
      const v = A[i]!,
        inv = F.inverse(v[j]!);
      for (let c = j; c < n; c++) v[c] = F.multiply(v[c]!, inv);
      for (let s = 0; s < A.length; s++) {
        if (s === i) continue;
        const dst = A[s]!,
          a = dst[j]!;
        if (a !== 0) for (let c = j; c < n; c++) dst[c] = F.add(dst[c]!, F.multiply(a, v[c]!));
      }
      pivots.push(j);
      i++;
    }
    return { rank: i, A, pivots };
  }
  if (reduce(r.generator).rank !== k) throw new RangeError('Generator rows are dependent');
  const H = reduce(r.generator.map((v) => v.map(F.conjugate))),
    P = new Set(H.pivots),
    dualBasis = Array.from({ length: n }, (_, i) => i)
      .filter((j) => !P.has(j))
      .map((j) => {
        const v = Array<number>(n).fill(0);
        v[j] = 1;
        for (const [i, col] of H.pivots.entries()) v[col] = H.A[i]![j]!;
        return v;
      });
  if (
    dualBasis.length !== n - k ||
    dualBasis.some((v) => r.generator.some((g) => F.hermitianInnerProduct(v, g) !== 0))
  )
    throw new Error('Hermitian dual construction invariant');
  const augmentedRank = reduce([...r.generator, ...dualBasis]).rank,
    contained = augmentedRank === k;
  return {
    status: contained
      ? ('certified-binary-extension-Hermitian-dual-containment' as const)
      : ('certified-binary-extension-not-Hermitian-dual-containing' as const),
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, dualBasis, augmentedRank]))
        .digest('hex'),
      length: n,
      classicalDimension: k,
      quantumAlphabet: 2 ** (r.field.degree / 2),
      hermitianDualBasis: dualBasis,
      augmentedRank,
      hermitianDualContaining: contained,
      quantumDimension: contained ? 2 * k - n : null,
      quantumDistanceEstablished: false as const,
    },
  };
}
