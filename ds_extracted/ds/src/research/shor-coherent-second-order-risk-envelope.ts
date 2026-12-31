import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import { verifyShorCoherentFaultProbabilityEnvelope } from './shor-coherent-fault-probability-envelope-replay.js';
import {
  certifyShorCoherentFaultProbabilityEnvelope,
  type ShorCoherentFaultProbabilityEnvelopeRequest,
} from './shor-coherent-fault-probability-envelope.js';
import {
  verifyShorCoherentDoubleFaultAudit,
  type ShorCoherentDoubleFaultAuditReport,
} from './shor-coherent-double-fault-audit-replay.js';
export interface ShorCoherentSecondOrderRiskEnvelopeRequest extends ShorCoherentFaultProbabilityEnvelopeRequest {
  readonly doubleFaultAudit: ShorCoherentDoubleFaultAuditReport;
  readonly doubleFaultAuditMaxIntegerBits: number;
}
/** Exactly integrate all zero-, one-, and two-location fault events from
 * independent certified logical responses. The only undecided loss is
 * conditional on at least three distinct fault locations. This is a finite
 * rigorous interval, not an asymptotic approximation. */
export function certifyShorCoherentSecondOrderRiskEnvelope(
  input: ShorCoherentSecondOrderRiskEnvelopeRequest,
) {
  const r = structuredClone(input),
    A = boundedComplexRational(r.maxIntegerBits),
    scope = 'finite-Shor-second-order-complete-distinct-location-risk-envelope' as const;
  const firstRequest = {
      faultAudit: r.faultAudit,
      faultAuditMaxIntegerBits: r.faultAuditMaxIntegerBits,
      locationFaultProbabilities: r.locationFaultProbabilities,
      maxIntegerBits: r.maxIntegerBits,
    },
    first = certifyShorCoherentFaultProbabilityEnvelope(firstRequest),
    fv = verifyShorCoherentFaultProbabilityEnvelope(firstRequest, first),
    dv = verifyShorCoherentDoubleFaultAudit(
      { maxPairPatterns: 63729, maxIntegerBits: r.doubleFaultAuditMaxIntegerBits },
      r.doubleFaultAudit,
    );
  if (!fv.certificate || !first.certificate || !dv.certificate || !r.doubleFaultAudit.certificate)
    return { status: 'Shor-second-order-risk-proof-withheld' as const, scope, certificate: null };
  const f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    one = A.f(1n),
    ser = serializeSignedRational;
  try {
    const ps = r.locationFaultProbabilities.map(f),
      qs = ps.map((x) => A.sub(one, x)),
      mul = (xs: readonly SignedRational[]) => xs.reduce(A.mul, one);
    let p2 = A.f(0n),
      loss2 = A.f(0n);
    const rows = [];
    for (const row of r.doubleFaultAudit.certificate.pairRows) {
      const i = row.firstOperation,
        j = row.secondOperation,
        event = A.mul(A.mul(ps[i]!, ps[j]!), mul(qs.filter((_, k) => k !== i && k !== j))),
        response = f(row.meanDoubleFaultInfidelity),
        loss = A.mul(event, response);
      p2 = A.add(p2, event);
      loss2 = A.add(loss2, loss);
      rows.push({
        firstOperation: i,
        secondOperation: j,
        exactlyTwoFaultProbability: ser(event),
        conditionalMeanInfidelity: ser(response),
        lossContribution: ser(loss),
      });
    }
    const triple = A.sub(f(first.certificate.multipleFaultProbability), p2),
      lower = A.add(f(fv.certificate.logicalInfidelityLower), loss2),
      upper = A.add(lower, triple);
    return {
      status: 'certified-Shor-finite-second-order-risk-envelope' as const,
      scope,
      certificate: {
        firstOrderRiskProof: first,
        independentFirstOrderReplay: fv,
        independentDoubleFaultReplay: dv,
        pairRows: rows,
        exactlyTwoFaultProbability: ser(p2),
        atLeastThreeFaultProbability: ser(triple),
        exactlyTwoFaultLoss: ser(loss2),
        logicalInfidelityLower: ser(lower),
        logicalInfidelityUpper: ser(upper),
        higherFaultResponsesEvaluated: false as const,
        hardwareRiskMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-second-order-risk-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
