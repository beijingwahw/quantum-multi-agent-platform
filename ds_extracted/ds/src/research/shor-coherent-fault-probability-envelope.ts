import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import {
  verifyShorDecodeFirstCoherentFaultAudit,
  type ShorDecodeFirstCoherentFaultAuditReport,
} from './shor-decode-first-coherent-fault-audit-replay.js';
export interface ShorCoherentFaultProbabilityEnvelopeRequest {
  readonly faultAudit: ShorDecodeFirstCoherentFaultAuditReport;
  readonly faultAuditMaxIntegerBits: number;
  /** One independent stochastic fault probability per logical recovery operation.
   * Conditional on a fault, all nonidentity Pauli products are uniform. */
  readonly locationFaultProbabilities: ReadonlyArray<{
    readonly numerator: number | string;
    readonly denominator: number | string;
  }>;
  readonly maxIntegerBits: number;
}
/** Integrate independently replayed exact single-fault responses into a
 * finite-risk bracket. All zero/one-fault contributions are exact; with
 * two or more faults unknown loss lies in [0,1]. No independence of logical
 * failures is assumed, only declared independent physical location events. */
export function certifyShorCoherentFaultProbabilityEnvelope(
  input: ShorCoherentFaultProbabilityEnvelopeRequest,
) {
  const r = structuredClone(input),
    b = r.maxIntegerBits,
    scope = 'exact-independent-location-Shor-recovery-risk-envelope' as const;
  if (
    r.locationFaultProbabilities.length !== 15 ||
    !Number.isSafeInteger(b) ||
    b < 1 ||
    b > 4096 ||
    !Number.isSafeInteger(r.faultAuditMaxIntegerBits) ||
    r.faultAuditMaxIntegerBits < 1 ||
    r.faultAuditMaxIntegerBits > 4096
  )
    throw new RangeError('Invalid bounded Shor fault probability envelope request');
  const v = verifyShorDecodeFirstCoherentFaultAudit(
    { maxFaultPatterns: 381, maxIntegerBits: r.faultAuditMaxIntegerBits },
    r.faultAudit,
  );
  if (!v.certificate || !r.faultAudit.certificate)
    return { status: 'Shor-risk-envelope-fault-proof-withheld' as const, scope, certificate: null };
  const A = boundedComplexRational(b),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re,
    one = A.f(1n),
    zero = A.f(0n);
  try {
    const ps = r.locationFaultProbabilities.map(f);
    if (ps.some((p) => p.n < 0n || p.n > p.d))
      throw new RangeError('Invalid Shor location probability');
    const qs = ps.map((x) => A.sub(one, x)),
      mulAll = (xs: readonly SignedRational[]) => xs.reduce(A.mul, one),
      noFault = mulAll(qs);
    let single = zero,
      infidelity = zero;
    const rows = [];
    for (const [i, p] of ps.entries()) {
      const event = A.mul(p, mulAll(qs.filter((_, j) => j !== i))),
        response = f(r.faultAudit.certificate.recoveryFaultRows[i]!.meanSingleFaultInfidelity),
        contribution = A.mul(event, response);
      single = A.add(single, event);
      infidelity = A.add(infidelity, contribution);
      rows.push({
        operationIndex: i,
        exactlyOneFaultProbability: serializeSignedRational(event),
        conditionalMeanInfidelity: serializeSignedRational(response),
        infidelityContribution: serializeSignedRational(contribution),
      });
    }
    const multi = A.sub(A.sub(one, noFault), single),
      upper = A.add(infidelity, multi);
    return {
      status: 'certified-Shor-coherent-finite-risk-envelope' as const,
      scope,
      certificate: {
        rows,
        zeroFaultProbability: serializeSignedRational(noFault),
        exactlyOneFaultProbability: serializeSignedRational(single),
        multipleFaultProbability: serializeSignedRational(multi),
        logicalInfidelityLower: serializeSignedRational(infidelity),
        logicalInfidelityUpper: serializeSignedRational(upper),
        logicalFidelityLower: serializeSignedRational(A.sub(one, upper)),
        logicalFidelityUpper: serializeSignedRational(A.sub(one, infidelity)),
        multipleFaultResponsesEvaluated: false as const,
        hardwareRiskMeasured: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-risk-envelope-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
