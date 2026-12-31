import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  reduceCzzdSymmetryPolynomialsModuloCubic,
  CzzdSymmetryPolynomialReductionRequest,
} from './czzd-symmetry-polynomial-reduction.js';
export type CzzdSymmetryPolynomialReductionReport = ReturnType<
  typeof reduceCzzdSymmetryPolynomialsModuloCubic
>;
/** Independent exact identity check for each transmitted quotient/remainder.
 * This reconstructs the original coefficient vector by convolution instead
 * of trusting the producer's polynomial division or its own check. */
export function verifyCzzdSymmetryPolynomialReduction(
  input: CzzdSymmetryPolynomialReductionRequest,
  claimed: CzzdSymmetryPolynomialReductionReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-exact-convolution-replay-for-CZZD-symmetry-cubic-remainders' as const;
  if (
    r.balancedCubic.length !== 4 ||
    r.q.length < 1 ||
    r.q.length > 5 ||
    r.p0.length < 1 ||
    r.p0.length > 37 ||
    r.p1.length < 1 ||
    r.p1.length > 35 ||
    r.zStar.length < 1 ||
    r.zStar.length > 73 ||
    !Number.isSafeInteger(r.maxReductionSteps) ||
    r.maxReductionSteps < 1 ||
    r.maxReductionSteps > 500
  )
    throw new RangeError('Invalid symmetry reduction replay bounds');
  if (p.certificate === null)
    return { status: 'producer-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    a = boundedComplexRational(r.maxRationalBits),
    zero = a.f(0n),
    read = (x: { readonly numerator: string; readonly denominator: string }) =>
      a.pc({ realNumerator: x.numerator, imaginaryNumerator: '0', denominator: x.denominator }).re,
    trim = (x: SignedRational[]) => {
      while (x.at(-1)?.n === 0n) x.pop();
      return x;
    },
    B = trim(r.balancedCubic.map(read)),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  if (B.length !== 4) throw new RangeError('Finite affine cubic required');
  let steps = 0;
  for (const name of ['q', 'p0', 'p1', 'zStar'] as const) {
    const source = trim(r[name].map(read)),
      claim = c[name];
    if (
      claim.remainder.length < 1 ||
      claim.remainder.length > 3 ||
      claim.quotient.length < 1 ||
      claim.quotient.length > Math.max(1, source.length - 3)
    )
      return mismatch('invalid polynomial quotient or remainder shape');
    const rem = trim(claim.remainder.map(read)),
      quot = trim(claim.quotient.map(read));
    steps += Math.max(0, source.length - 3);
    const n = Math.max(source.length, rem.length, quot.length ? quot.length + B.length - 1 : 0),
      reconstructed = Array.from({ length: n }, (_, i) => {
        let z = rem[i] ?? zero;
        for (let j = 0; j < B.length; j++) {
          const x = quot[i - j];
          if (x !== undefined) z = a.add(z, a.mul(x, B[j]!));
        }
        return z;
      });
    if (
      JSON.stringify(trim(reconstructed).map(serializeSignedRational)) !==
      JSON.stringify(source.map(serializeSignedRational))
    )
      return mismatch(`quotient identity invalid for ${name}`);
  }
  const digest = createHash('sha256').update(JSON.stringify(r)).digest('hex');
  if (
    c.modelDigest !== digest ||
    c.reductionSteps !== steps ||
    steps > r.maxReductionSteps ||
    JSON.stringify([
      c.allQuotientIdentitiesVerified,
      c.equalityOnlyAtBalancedCubicRoots,
      c.outputSymmetrySignEstablished,
    ]) !== JSON.stringify([true, true, false])
  )
    return mismatch('reduction context or scope differs');
  return {
    status: 'verified-exact-symmetry-cubic-remainders' as const,
    scope,
    certificate: {
      modelDigest: digest,
      reductionSteps: steps,
      allFourQuotientIdentitiesIndependentlyVerified: true as const,
      equalityOnlyAtBalancedCubicRoots: true as const,
    },
  };
}
