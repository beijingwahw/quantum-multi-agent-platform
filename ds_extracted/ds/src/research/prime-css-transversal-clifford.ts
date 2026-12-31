import { createHash } from 'node:crypto';
import {
  certifyPrimeCssLogicalBasis,
  type PrimeCssLogicalCode,
} from './prime-css-logical-certificate.js';
export type CenteredPrimeClifford = 'I' | 'F' | 'Finv' | 'P' | 'Pinv';
export interface PrimeCssTransversalCliffordRequest {
  readonly code: PrimeCssLogicalCode;
  readonly sitePrograms: ReadonlyArray<readonly CenteredPrimeClifford[]>;
  /** Optional [logical X images, logical Z images], each [x...,z...]. */
  readonly expectedLogicalImages?: ReadonlyArray<readonly number[]>;
}
const mod = (x: number, p: number) => ((x % p) + p) % p;
const allowed = new Set<CenteredPrimeClifford>(['I', 'F', 'Finv', 'P', 'Pinv']);
/** The centered odd-prime Weyl convention W(x,z)=omega^(xz/2) X^x Z^z
 * makes Fourier and quadratic phase maps exact without hidden Pauli phases.
 * Verify stabilizer group membership and the induced dual logical maps. */
export function certifyPrimeCssTransversalClifford(input: PrimeCssTransversalCliffordRequest) {
  const r = structuredClone(input),
    basis = certifyPrimeCssLogicalBasis(r.code),
    p = basis.prime,
    n = basis.physicalQudits,
    k = basis.logicalQudits;
  if (
    p === 2 ||
    r.sitePrograms.length !== n ||
    r.sitePrograms.some((program) => program.length > 16 || program.some((g) => !allowed.has(g)))
  )
    throw new RangeError('Invalid odd-prime centered transversal Clifford program');
  if (
    r.expectedLogicalImages !== undefined &&
    (r.expectedLogicalImages.length !== 2 * k ||
      r.expectedLogicalImages.some(
        (row) =>
          row.length !== 2 * k ||
          Array.from(row).some((a) => !Number.isInteger(a) || a < 0 || a >= p),
      ))
  )
    throw new RangeError('Invalid expected logical Clifford images');
  const zero = Array<number>(n).fill(0);
  function transport(x: readonly number[], z: readonly number[]) {
    const a = [...x],
      b = [...z];
    for (let i = 0; i < n; i++)
      for (const gate of r.sitePrograms[i]!) {
        const u = a[i]!,
          v = b[i]!;
        if (gate === 'F') {
          a[i] = mod(-v, p);
          b[i] = u;
        }
        if (gate === 'Finv') {
          a[i] = v;
          b[i] = mod(-u, p);
        }
        if (gate === 'P') b[i] = mod(v + u, p);
        if (gate === 'Pinv') b[i] = mod(v - u, p);
      }
    const c = basis.classify(a, b);
    return { x: a, z: b, ...c };
  }
  const scope =
    'exact-centered-odd-prime-weyl-transversal-css-code-space-clifford-not-noisy-circuit-proof' as const;
  const stabilizers = [
    ...r.code.xChecks.map((x) => transport(x, zero)),
    ...r.code.zChecks.map((z) => transport(zero, z)),
  ];
  if (
    stabilizers.some((s) =>
      [...s.xSyndrome, ...s.zSyndrome, ...s.logicalX, ...s.logicalZ].some((v) => v !== 0),
    )
  )
    return { status: 'stabilizer-not-preserved' as const, scope, certificate: null };
  const logical = [
    ...r.code.logicalX.map((x) => transport(x, zero)),
    ...r.code.logicalZ.map((z) => transport(zero, z)),
  ];
  if (logical.some((s) => [...s.xSyndrome, ...s.zSyndrome].some((v) => v !== 0)))
    return { status: 'logical-normalizer-not-preserved' as const, scope, certificate: null };
  const images = logical.map((x) => [...x.logicalX, ...x.logicalZ]);
  const symplectic = (a: readonly number[], b: readonly number[]) =>
    a.slice(0, k).reduce((s, x, i) => mod(s + x * b[k + i]! - a[k + i]! * b[i]!, p), 0);
  for (const [i, a] of images.entries())
    for (const [j, b] of images.entries()) {
      const expected = i < k && j === i + k ? 1 : i >= k && j === i - k ? p - 1 : 0;
      if (symplectic(a, b) !== expected)
        throw new Error('Logical centered Clifford symplectic invariant');
    }
  if (
    r.expectedLogicalImages !== undefined &&
    images.some((row, i) => row.some((v, j) => v !== r.expectedLogicalImages![i]![j]))
  )
    return { status: 'logical-image-mismatch' as const, scope, certificate: null };
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      codeDigest: basis.digest,
      programDigest: createHash('sha256')
        .update(JSON.stringify([basis.digest, r.sitePrograms]))
        .digest('hex'),
      stabilizerImages: stabilizers,
      logicalImages: images,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
