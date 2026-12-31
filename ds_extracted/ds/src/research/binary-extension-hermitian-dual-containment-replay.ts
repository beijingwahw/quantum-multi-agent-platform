import { createHash } from 'node:crypto';
import { createBinaryExtensionField } from './binary-extension-field.js';
import type {
  certifyBinaryExtensionHermitianDualContainment,
  BinaryExtensionHermitianDualContainmentRequest,
} from './binary-extension-hermitian-dual-containment.js';
export type BinaryExtensionHermitianDualContainmentReport = ReturnType<
  typeof certifyBinaryExtensionHermitianDualContainment
>;
/** Independent dual certificate: check basis rank and orthogonality,
 * then dual self-orthogonality for containment. Cross-check the claimed
 * augmented rank using a forward-only elimination. */
export function verifyBinaryExtensionHermitianDualContainment(
  input: BinaryExtensionHermitianDualContainmentRequest,
  claimed: BinaryExtensionHermitianDualContainmentReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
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
    throw new RangeError('Invalid Hermitian containment replay generator');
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
        inv = F.inverse(row[j]!);
      for (let s = i + 1; s < A.length; s++) {
        const dst = A[s]!,
          a = F.multiply(dst[j]!, inv);
        if (a !== 0) for (let t = j; t < n; t++) dst[t] = F.add(dst[t]!, F.multiply(a, row[t]!));
      }
      i++;
    }
    return i;
  }
  if (rank(r.generator) !== k) throw new RangeError('Generator rank deficient');
  if (
    dual.length !== n - k ||
    dual.some((v) => v.length !== n || v.some((x) => !safe(x, 0, F.size - 1))) ||
    rank(dual) !== n - k ||
    dual.some((x) => r.generator.some((y) => F.hermitianInnerProduct(x, y) !== 0))
  )
    return mismatch('claimed Hermitian dual basis not complete');
  const contained = dual.every((x) => dual.every((y) => F.hermitianInnerProduct(x, y) === 0)),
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
        2 ** (r.field.degree / 2),
        augmentedRank,
        contained,
        contained ? 2 * k - n : null,
        false,
      ])
  )
    return mismatch('Hermitian containment or dimension proof differs');
  return {
    status: 'verified-binary-extension-Hermitian-dual-containment' as const,
    certificate: {
      modelDigest: digest,
      hermitianDualContaining: contained,
      quantumDimension: contained ? 2 * k - n : null,
      quantumDistanceEstablished: false as const,
    },
  };
}
