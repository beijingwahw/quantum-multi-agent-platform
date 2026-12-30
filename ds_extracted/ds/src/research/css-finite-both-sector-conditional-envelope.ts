import {
  auditCssFiniteSingleShotBothSectors,
  type CssFiniteSingleShotBothSectorAuditRequest,
} from './css-finite-single-shot-both-sector-audit.js';
import {
  evaluateSingleShotConditionalExactEnvelope,
  type SingleShotConditionalExactEnvelopeRequest,
} from './single-shot-conditional-exact-envelope.js';
export interface CssFiniteBothSectorConditionalEnvelopeRequest {
  readonly finite: CssFiniteSingleShotBothSectorAuditRequest;
  readonly envelope: Omit<
    SingleShotConditionalExactEnvelopeRequest,
    'qubits' | 'conservativeScale'
  >;
}
/** Both finite sectors and the independently verified positive distance
 * scale gate the externally supplied conditional theorem envelope. */
export function auditCssFiniteBothSectorConditionalEnvelope(
  input: CssFiniteBothSectorConditionalEnvelopeRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-both-sector-structural-gate-and-external-conditional-envelope' as const;
  const p = auditCssFiniteSingleShotBothSectors(r.finite);
  if (p.certificate === null)
    return { status: 'finite-both-sector-audit-withheld' as const, scope, certificate: null };
  if (p.status !== 'finite-both-sector-checks-pass')
    return {
      status: 'finite-both-sector-not-admitted' as const,
      scope,
      certificate: { finite: p, envelope: null, familyThresholdClaimAllowed: false as const },
    };
  const envelope = evaluateSingleShotConditionalExactEnvelope({
    ...r.envelope,
    qubits: r.finite.xSector.structure.shadowContraction.shadow.qubits,
    conservativeScale: p.certificate.conservativeFiniteScale,
  });
  return {
    status:
      envelope.certificate === null
        ? ('conditional-envelope-withheld' as const)
        : ('conditional-envelope-evaluated' as const),
    scope,
    certificate: { finite: p, envelope, familyThresholdClaimAllowed: false as const },
  };
}
