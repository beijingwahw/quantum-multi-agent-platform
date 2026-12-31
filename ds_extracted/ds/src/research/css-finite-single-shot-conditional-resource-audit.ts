import {
  auditCssFiniteSingleShotDistance,
  type CssFiniteSingleShotDistanceAuditRequest,
} from './css-finite-single-shot-distance-audit.js';
import {
  evaluateSingleShotConditionalExactEnvelope,
  type SingleShotConditionalExactEnvelopeRequest,
} from './single-shot-conditional-exact-envelope.js';
export interface CssFiniteSingleShotConditionalResourceAuditRequest {
  readonly finite: CssFiniteSingleShotDistanceAuditRequest;
  readonly envelope: Omit<
    SingleShotConditionalExactEnvelopeRequest,
    'qubits' | 'conservativeScale'
  >;
}
/** Bind a conditional externally justified theorem envelope only to a
 * positive independently checked finite confinement/distance scale; finite
 * structural violations cannot be hidden behind declared constants. */
export function auditCssFiniteSingleShotConditionalResources(
  input: CssFiniteSingleShotConditionalResourceAuditRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-structural-gate-plus-externally-asserted-conditional-single-shot-envelope' as const;
  const f = auditCssFiniteSingleShotDistance(r.finite);
  if (f.status !== 'verified-finite-distance-scale')
    return { status: 'finite-distance-proof-withheld' as const, scope, certificate: null };
  const c = f.certificate;
  if (!c.positiveScale || !c.finiteStructurePass)
    return {
      status: 'finite-structure-or-scale-not-admitted' as const,
      scope,
      certificate: { finite: f, envelope: null, familyThresholdClaimAllowed: false as const },
    };
  const envelope = evaluateSingleShotConditionalExactEnvelope({
    ...r.envelope,
    qubits: r.finite.structure.shadowContraction.shadow.qubits,
    conservativeScale: c.finiteDistanceConfinementScale,
  });
  return {
    status:
      envelope.certificate === null
        ? ('conditional-envelope-withheld' as const)
        : ('conditional-envelope-evaluated' as const),
    scope,
    certificate: { finite: f, envelope, familyThresholdClaimAllowed: false as const },
  };
}
