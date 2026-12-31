import {
  certifySubspaceLeadingSupportOrder,
  type SubspaceLeadingSupportOrderRequest,
} from './subspace-leading-support-order.js';
import { exactProbability, serializeExactProbability } from './exact-probability.js';
export interface SubspaceSmallAngleNoncancellationRequest extends SubspaceLeadingSupportOrderRequest {
  readonly targetBasisIndex: number;
  readonly maxAngleCertificateBits: number;
  readonly maxProbabilityCertificateBits: number;
}
/** For a finite product of clique-generator exponentials, norm coefficient
 * bounds are S^j/j!, S=sum ||A_g||. At positive epsilon with epsilon*S<=1
 * the Taylor tail past order k is at most 3(S epsilon)^(k+1)/(k+1)!.
 * A common rational angle below 1/(6 max(1,S)^(K+1)) therefore keeps every
 * leading coefficient (magnitude >=1) strictly noncancelling. */
export function certifySubspaceSmallAngleNoncancellation(
  input: SubspaceSmallAngleNoncancellationRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.targetBasisIndex, 0, r.dimensionCap - 1) ||
    !safe(r.maxAngleCertificateBits, 1, 65536) ||
    !safe(r.maxProbabilityCertificateBits, 1, 65536)
  )
    throw new RangeError('Invalid bounded small-angle noncancellation certificate');
  const leading = certifySubspaceLeadingSupportOrder(r),
    scope =
      'explicit-rational-common-small-angle-noncancellation-bound-for-zero-cost-single-basis-clique-circuit' as const;
  if (leading.certificate === null)
    return { status: 'leading-proof-withheld' as const, scope, certificate: null };
  const row = leading.certificate.rows.find((x) => x.basisIndex === r.targetBasisIndex);
  if (row === undefined)
    return { status: 'target-not-structurally-reachable' as const, scope, certificate: null };
  const K = leading.certificate.rows.reduce((v, x) => Math.max(v, x.leadingOrder), 0),
    S = BigInt(leading.certificate.generatorNormSum);
  // Bound the integer size before exponentiation; actual reduced result
  // is checked independently as well.
  const base = S > 1n ? S : 1n;
  if (S !== 0n && base.toString(2).length * (K + 1) + 3 > r.maxAngleCertificateBits + K + 1)
    return { status: 'angle-rational-budget-exhausted' as const, scope, certificate: null };
  const denominator = S === 0n ? 1n : 6n * base ** BigInt(K + 1);
  if (denominator.toString(2).length > r.maxAngleCertificateBits)
    return { status: 'angle-rational-budget-exhausted' as const, scope, certificate: null };
  const multiplicity = BigInt(row.leadingCoefficientMagnitude),
    k = row.leadingOrder;
  const probabilityExponent = 2 * k;
  // At epsilon=1/D, |amplitude| >= multiplicity epsilon^k/2.
  // The identity-only case has exact probability one.
  if (
    S !== 0n &&
    probabilityExponent * denominator.toString(2).length + 3 >
      r.maxProbabilityCertificateBits + probabilityExponent
  )
    return { status: 'probability-rational-budget-exhausted' as const, scope, certificate: null };
  const d = S === 0n ? 1n : 4n * denominator ** BigInt(probabilityExponent),
    n = S === 0n ? 1n : multiplicity * multiplicity;
  if (
    d.toString(2).length > r.maxProbabilityCertificateBits ||
    n.toString(2).length > r.maxProbabilityCertificateBits
  )
    return { status: 'probability-rational-budget-exhausted' as const, scope, certificate: null };
  const probability = exactProbability(n, d, r.maxProbabilityCertificateBits);
  return {
    status: 'certified-positive-probability-at-common-angle' as const,
    scope,
    certificate: {
      modelDigest: leading.certificate.modelDigest,
      diagnosticDigest: leading.certificate.diagnosticDigest,
      angleMultiplierDigest: leading.certificate.angleMultiplierDigest,
      groupAngleMultipliers: leading.certificate.groupAngleMultipliers,
      maximumLeadingOrder: K,
      generatorNormSum: S.toString(),
      commonPositiveAngleUpper: { numerator: '1', denominator: denominator.toString() },
      targetBasisIndex: r.targetBasisIndex,
      targetLeadingOrder: k,
      targetLeadingMultiplicity: multiplicity.toString(),
      targetProbabilityLowerAtAngleUpper: serializeExactProbability(probability),
      zeroCostPhasesRequired: true as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
