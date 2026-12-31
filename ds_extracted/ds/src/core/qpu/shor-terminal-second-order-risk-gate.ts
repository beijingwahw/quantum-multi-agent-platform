import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { certifyShorCoherentDoubleFaultAudit } from '../../research/shor-coherent-double-fault-audit.js';
import { certifyShorCoherentSecondOrderRiskEnvelope } from '../../research/shor-coherent-second-order-risk-envelope.js';
import { verifyShorCoherentSecondOrderRiskEnvelope } from '../../research/shor-coherent-second-order-risk-envelope-replay.js';
import {
  verifyShorTerminalRiskGatedPlan,
  type ShorTerminalRiskGatedPlanReport,
} from './shor-terminal-risk-gated-plan-replay.js';
import type { ShorTerminalRiskGatedPlanRequest } from './shor-terminal-risk-gated-plan.js';
export interface ShorTerminalSecondOrderRiskGateRequest {
  readonly originalRequest: ShorTerminalRiskGatedPlanRequest;
  readonly originalDecision: ShorTerminalRiskGatedPlanReport;
  readonly maxDoubleFaultPatterns: number;
  readonly doubleFaultAuditMaxIntegerBits: number;
}
/** Refine verified first-order risk decision with complete double-location
 * fault evidence. A nested interval may resolve an undecided budget;
 * admit only upper <= cap and exclude only lower > cap. */
export function refineShorTerminalSecondOrderRiskGate(
  input: ShorTerminalSecondOrderRiskGateRequest,
) {
  const r = structuredClone(input),
    original = r.originalRequest,
    A = boundedComplexRational(original.maxIntegerBits),
    scope = 'Shor-terminal-risk-gate-complete-second-order-refinement' as const,
    v = verifyShorTerminalRiskGatedPlan(original, r.originalDecision),
    old = r.originalDecision.certificate;
  if (!v.certificate || !old?.planProof.certificate)
    return {
      status: 'Shor-second-order-gate-original-proof-withheld' as const,
      scope,
      certificate: null,
    };
  const f = (x: { numerator: number | string; denominator: number | string }) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const doubleFaultAudit = certifyShorCoherentDoubleFaultAudit({
        maxPairPatterns: r.maxDoubleFaultPatterns,
        maxIntegerBits: r.doubleFaultAuditMaxIntegerBits,
      }),
      req = {
        faultAudit: old.planProof.certificate.coherentFaultProof,
        faultAuditMaxIntegerBits: original.planning.maxIntegerBits,
        locationFaultProbabilities: original.locationFaultProbabilities,
        maxIntegerBits: original.maxIntegerBits,
        doubleFaultAudit,
        doubleFaultAuditMaxIntegerBits: r.doubleFaultAuditMaxIntegerBits,
      },
      proof = certifyShorCoherentSecondOrderRiskEnvelope(req),
      replay = verifyShorCoherentSecondOrderRiskEnvelope(req, proof);
    if (!replay.certificate)
      return {
        status: 'Shor-second-order-gate-refinement-withheld' as const,
        scope,
        certificate: null,
      };
    const lo = f(replay.certificate.logicalInfidelityLower),
      hi = f(replay.certificate.logicalInfidelityUpper),
      budget = f(original.maximumLogicalInfidelity),
      oldLo = f(v.certificate.logicalInfidelityLower),
      oldHi = f(v.certificate.logicalInfidelityUpper),
      cmp = (x: typeof lo, y: typeof lo) => x.n * y.d - y.n * x.d;
    if (cmp(lo, oldLo) < 0n || cmp(hi, oldHi) > 0n || cmp(lo, hi) > 0n)
      throw new Error('Second-order nested risk interval invariant');
    const admitted = cmp(hi, budget) <= 0n,
      exceeded = cmp(lo, budget) > 0n;
    return {
      status: admitted
        ? ('certified-Shor-second-order-risk-budget-admitted' as const)
        : exceeded
          ? ('certified-Shor-second-order-risk-budget-exceeded' as const)
          : ('Shor-second-order-risk-budget-unresolved' as const),
      scope,
      certificate: {
        originalReplay: v,
        doubleFaultAudit,
        refinedRiskProof: proof,
        independentRefinedRiskReplay: replay,
        logicalInfidelityLower: replay.certificate.logicalInfidelityLower,
        logicalInfidelityUpper: replay.certificate.logicalInfidelityUpper,
        mathematicalPlanAdmitted: admitted,
        budgetExceededEstablished: exceeded,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-second-order-gate-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
