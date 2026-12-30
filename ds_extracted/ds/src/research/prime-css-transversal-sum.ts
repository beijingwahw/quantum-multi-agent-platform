import { createHash } from 'node:crypto';
import {
  certifyPrimeCssLogicalBasis,
  type PrimeCssLogicalCode,
} from './prime-css-logical-certificate.js';
export interface PrimeCssTransversalSumRequest {
  readonly control: PrimeCssLogicalCode;
  readonly target: PrimeCssLogicalCode;
  readonly expectedLogicalImages?: ReadonlyArray<readonly number[]>;
}
/** Exact centered odd-prime Weyl transport for transversal controlled-SUM
 * between two actual CSS code bases. Each corresponding pair is coupled,
 * with no unverified equivalence assumption between the two codes. */
export function certifyPrimeCssTransversalSum(input: PrimeCssTransversalSumRequest) {
  const r = structuredClone(input),
    a = certifyPrimeCssLogicalBasis(r.control),
    b = certifyPrimeCssLogicalBasis(r.target),
    p = a.prime,
    n = a.physicalQudits,
    k = a.logicalQudits + b.logicalQudits;
  if (p === 2 || b.prime !== p || b.physicalQudits !== n)
    throw new RangeError('Incompatible odd-prime transversal SUM code bases');
  if (
    r.expectedLogicalImages !== undefined &&
    (r.expectedLogicalImages.length !== 2 * k ||
      r.expectedLogicalImages.some(
        (row) =>
          row.length !== 2 * k ||
          Array.from(row).some((v) => !Number.isInteger(v) || v < 0 || v >= p),
      ))
  )
    throw new RangeError('Invalid expected transversal SUM logical maps');
  const mod = (v: number) => ((v % p) + p) % p,
    zero = Array<number>(n).fill(0);
  function transport(
    ax: readonly number[],
    az: readonly number[],
    bx: readonly number[],
    bz: readonly number[],
  ) {
    const c = a.classify(
      ax,
      az.map((z, i) => mod(z - bz[i]!)),
    );
    const t = b.classify(
      bx.map((x, i) => mod(x + ax[i]!)),
      bz,
    );
    return {
      syndrome: [...c.xSyndrome, ...c.zSyndrome, ...t.xSyndrome, ...t.zSyndrome],
      logical: [...c.logicalX, ...t.logicalX, ...c.logicalZ, ...t.logicalZ],
    };
  }
  const scope =
    'exact-centered-odd-prime-transversal-sum-css-code-space-map-not-circuit-fault-tolerance' as const;
  const stabilizers = [
    ...r.control.xChecks.map((x) => transport(x, zero, zero, zero)),
    ...r.control.zChecks.map((z) => transport(zero, z, zero, zero)),
    ...r.target.xChecks.map((x) => transport(zero, zero, x, zero)),
    ...r.target.zChecks.map((z) => transport(zero, zero, zero, z)),
  ];
  if (stabilizers.some((s) => [...s.syndrome, ...s.logical].some((x) => x !== 0)))
    return { status: 'stabilizer-not-preserved' as const, scope, certificate: null };
  const images = [
    ...r.control.logicalX.map((x) => transport(x, zero, zero, zero)),
    ...r.target.logicalX.map((x) => transport(zero, zero, x, zero)),
    ...r.control.logicalZ.map((z) => transport(zero, z, zero, zero)),
    ...r.target.logicalZ.map((z) => transport(zero, zero, zero, z)),
  ];
  if (images.some((s) => s.syndrome.some((x) => x !== 0)))
    return { status: 'logical-normalizer-not-preserved' as const, scope, certificate: null };
  const logicalImages = images.map((x) => x.logical);
  const symplectic = (x: readonly number[], y: readonly number[]) =>
    x.slice(0, k).reduce((s, v, i) => mod(s + v * y[k + i]! - x[k + i]! * y[i]!), 0);
  for (const [i, x] of logicalImages.entries())
    for (const [j, y] of logicalImages.entries()) {
      const expected = i < k && j === i + k ? 1 : i >= k && j === i - k ? p - 1 : 0;
      if (symplectic(x, y) !== expected)
        throw new Error('Transversal SUM logical symplectic invariant');
    }
  if (
    r.expectedLogicalImages !== undefined &&
    logicalImages.some((row, i) => row.some((v, j) => v !== r.expectedLogicalImages![i]![j]))
  )
    return { status: 'logical-image-mismatch' as const, scope, certificate: null };
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      controlCodeDigest: a.digest,
      targetCodeDigest: b.digest,
      transportDigest: createHash('sha256')
        .update(JSON.stringify([a.digest, b.digest, logicalImages]))
        .digest('hex'),
      logicalImages,
      stabilizerImages: stabilizers,
      physicalPairs: n,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
