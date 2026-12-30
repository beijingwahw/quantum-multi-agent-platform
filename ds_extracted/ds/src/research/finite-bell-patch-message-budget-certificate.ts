import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction } from './exact-probability.js';
import {
  compileFiniteBellPatchFrameLaw,
  type FiniteBellPatchFrameLawRequest,
} from './finite-bell-patch-frame-law.js';
import { certifyFiniteBinaryFrameOneBitSupportingLine } from './finite-binary-frame-one-bit-supporting-line.js';
import { evaluateFiniteBellPatchColumnParityRule } from './finite-bell-patch-column-parity-rule.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface FiniteBellPatchMessageBudgetCertificateRequest {
  readonly patch: FiniteBellPatchFrameLawRequest;
  readonly coverage: Fraction;
  readonly riskTarget: Fraction;
  readonly supportingSlope: Fraction;
  readonly maxMasks: number;
  readonly maxCellEvaluations: number;
  readonly maxAttainmentChecks: number;
}
/** Bind an all-encoder one-bit public-mixture converse and an independently
 * verified achievable boundary packet to the exact same finite patch law,
 * target and coverage. Nontrivial lower/upper budget bounds bracket b*. */
export function certifyFiniteBellPatchMessageBudget(
  input: FiniteBellPatchMessageBudgetCertificateRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-Bell-patch-one-way-public-coin-message-budget-separation-certificate' as const,
    p = compileFiniteBellPatchFrameLaw(r.patch);
  if (p.certificate === null)
    return { status: 'patch-law-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    target = parseExactProbabilityFraction(
      r.riskTarget.numerator,
      r.riskTarget.denominator,
      r.patch.maxIntegerBits,
    ),
    converse = certifyFiniteBinaryFrameOneBitSupportingLine({
      law: c.law,
      coverage: r.coverage,
      slope: r.supportingSlope,
      maxMasks: r.maxMasks,
      maxCellEvaluations: r.maxCellEvaluations,
      maxAttainmentChecks: r.maxAttainmentChecks,
    });
  if (converse.certificate === null)
    return { status: 'one-bit-converse-withheld' as const, scope, certificate: null };
  const ach = evaluateFiniteBellPatchColumnParityRule({ patch: r.patch, coverage: r.coverage });
  if (ach.certificate === null)
    return { status: 'column-packet-proof-withheld' as const, scope, certificate: null };
  if (ach.certificate.patch.certificate.modelDigest !== c.modelDigest)
    throw new Error('Message budget patch identity mismatch');
  const l = parseExactProbabilityFraction(
      converse.certificate.riskLowerBound.numerator,
      converse.certificate.riskLowerBound.denominator,
      r.patch.maxIntegerBits,
    ),
    u = parseExactProbabilityFraction(
      ach.certificate.selectiveRisk.numerator,
      ach.certificate.selectiveRisk.denominator,
      r.patch.maxIntegerBits,
    ),
    lower = l.p * target.q > target.p * l.q ? 2 : 0,
    upper = u.p * target.q <= target.p * u.q ? ach.certificate.transmittedBits : null,
    exact = upper !== null && lower === upper;
  return {
    status: exact
      ? ('certified-exact-minimum-finite-message-bits' as const)
      : ('certified-finite-message-budget-bounds' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(
          JSON.stringify([
            c.modelDigest,
            r.coverage,
            r.riskTarget,
            converse.certificate.modelDigest,
            ach.certificate.modelDigest,
          ]),
        )
        .digest('hex'),
      patchLawDigest: c.modelDigest,
      coverage: r.coverage,
      riskTarget: r.riskTarget,
      oneBitPublicMixtureConverse: converse,
      achievablePacket: ach,
      lowerBoundBits: lower,
      upperBoundBits: upper,
      exactMinimumBits: exact ? lower : null,
      oneWayPublicCoinModel: true as const,
      interactiveProtocolsBounded: false as const,
      asymptoticAreaLawEstablished: false as const,
    },
  };
}
