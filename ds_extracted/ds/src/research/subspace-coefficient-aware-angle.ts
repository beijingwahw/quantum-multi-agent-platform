import { certifySubspaceLeadingSupportOrder } from './subspace-leading-support-order.js';
import type { SubspaceSmallAngleNoncancellationRequest } from './subspace-small-angle-noncancellation.js';
import { exactProbability, serializeExactProbability } from './exact-probability.js';
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
/** Sharpen the common positive angle by retaining each target's exact
 * leading multiplicity c and factorial (k+1)! in the Taylor tail bound:
 * D >= 6*S^(k+1)/(c*(k+1)!). One angle remains valid for all reached states. */
export function certifySubspaceCoefficientAwareAngle(
  input: SubspaceSmallAngleNoncancellationRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.targetBasisIndex, 0, r.dimensionCap - 1) ||
    !safe(r.maxAngleCertificateBits, 1, 65536) ||
    !safe(r.maxProbabilityCertificateBits, 1, 65536)
  )
    throw new RangeError('Invalid coefficient-aware common-angle bound');
  const leading = certifySubspaceLeadingSupportOrder(r),
    scope = 'coefficient-aware-exact-rational-common-angle-leading-noncancellation-bound' as const;
  if (leading.certificate === null)
    return { status: 'leading-proof-withheld' as const, scope, certificate: null };
  const row = leading.certificate.rows.find((x) => x.basisIndex === r.targetBasisIndex);
  if (row === undefined)
    return { status: 'target-not-structurally-reachable' as const, scope, certificate: null };
  const S = BigInt(leading.certificate.generatorNormSum),
    K = leading.certificate.rows.reduce((m, x) => Math.max(m, x.leadingOrder), 0);
  let D = S > 1n ? S : 1n,
    work = 0;
  const power = [1n],
    factorial = [1n];
  const bit = (v: bigint) => v.toString(2).length;
  if (S !== 0n) {
    if (bit(S) > r.maxAngleCertificateBits)
      return { status: 'angle-rational-budget-exhausted' as const, scope, certificate: null };
    for (let j = 1; j <= K + 1; j++) {
      if (work === r.maxWork)
        return { status: 'angle-work-budget-exhausted' as const, scope, certificate: null };
      work++;
      const a = power[j - 1]! * S,
        b = factorial[j - 1]! * BigInt(j);
      if (bit(a) > r.maxAngleCertificateBits || bit(b) > r.maxAngleCertificateBits)
        return { status: 'angle-rational-budget-exhausted' as const, scope, certificate: null };
      power.push(a);
      factorial.push(b);
    }
    for (const x of leading.certificate.rows) {
      if (work === r.maxWork)
        return { status: 'angle-work-budget-exhausted' as const, scope, certificate: null };
      work++;
      const j = x.leadingOrder + 1,
        n = 6n * power[j]!,
        d = BigInt(x.leadingCoefficientMagnitude) * factorial[j]!;
      if (bit(n) > r.maxAngleCertificateBits || bit(d) > r.maxAngleCertificateBits)
        return { status: 'angle-rational-budget-exhausted' as const, scope, certificate: null };
      const bound = ceil(n, d);
      if (bound > D) D = bound;
    }
  }
  const k = row.leadingOrder,
    c = BigInt(row.leadingCoefficientMagnitude),
    exp = 2 * k;
  if (S !== 0n && exp * bit(D) + 3 > r.maxProbabilityCertificateBits + exp)
    return { status: 'probability-rational-budget-exhausted' as const, scope, certificate: null };
  const n = S === 0n ? 1n : c * c,
    d = S === 0n ? 1n : 4n * D ** BigInt(exp);
  if (bit(n) > r.maxProbabilityCertificateBits || bit(d) > r.maxProbabilityCertificateBits)
    return { status: 'probability-rational-budget-exhausted' as const, scope, certificate: null };
  return {
    status: 'certified-positive-probability-at-coefficient-aware-angle' as const,
    scope,
    certificate: {
      modelDigest: leading.certificate.modelDigest,
      diagnosticDigest: leading.certificate.diagnosticDigest,
      angleMultiplierDigest: leading.certificate.angleMultiplierDigest,
      targetBasisIndex: r.targetBasisIndex,
      leadingOrder: k,
      leadingMultiplicity: c.toString(),
      generatorNormSum: S.toString(),
      commonPositiveAngleUpper: { numerator: '1', denominator: D.toString() },
      targetProbabilityLowerAtAngleUpper: serializeExactProbability(
        exactProbability(n, d, r.maxProbabilityCertificateBits),
      ),
      work,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
