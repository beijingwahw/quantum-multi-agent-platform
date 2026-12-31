import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import {
  certifyShorCoherentFaultProbabilityEnvelope,
  type ShorCoherentFaultProbabilityEnvelopeRequest,
} from '../../research/shor-coherent-fault-probability-envelope.js';
import { verifyShorCoherentFaultProbabilityEnvelope } from '../../research/shor-coherent-fault-probability-envelope-replay.js';
import {
  compileShorTerminalRecoveryPlanningArtifact,
  type ShorTerminalRecoveryPlanningRequest,
} from './shor-terminal-recovery-planning-artifact.js';
import { verifyShorTerminalRecoveryPlanningArtifact } from './shor-terminal-recovery-planning-artifact-replay.js';
export interface ShorTerminalRiskGatedPlanRequest {
  readonly planning: ShorTerminalRecoveryPlanningRequest;
  readonly locationFaultProbabilities: ShorCoherentFaultProbabilityEnvelopeRequest['locationFaultProbabilities'];
  readonly maximumLogicalInfidelity: {
    readonly numerator: number | string;
    readonly denominator: number | string;
  };
  readonly maxIntegerBits: number;
}
/** Gate fixed terminal recovery on an exact finite location-fault bracket.
 * Upper <= budget admits a mathematical plan; lower > budget excludes it;
 * straddling intervals withhold admission without asserting infeasibility. */
export function compileShorTerminalRiskGatedPlan(input: ShorTerminalRiskGatedPlanRequest) {
  const r = structuredClone(input),
    scope = 'finite-Shor-terminal-recovery-declared-risk-gate' as const,
    A = boundedComplexRational(r.maxIntegerBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const budget = f(r.maximumLogicalInfidelity);
    if (budget.n < 0n || budget.n > budget.d)
      throw new RangeError('Invalid maximum logical infidelity');
    const plan = compileShorTerminalRecoveryPlanningArtifact(r.planning),
      pv = verifyShorTerminalRecoveryPlanningArtifact(r.planning, plan);
    if (!plan.certificate || !pv.certificate)
      return { status: 'Shor-risk-gate-plan-withheld' as const, scope, certificate: null };
    const req = {
        faultAudit: plan.certificate.coherentFaultProof,
        faultAuditMaxIntegerBits: r.planning.maxIntegerBits,
        locationFaultProbabilities: r.locationFaultProbabilities,
        maxIntegerBits: r.maxIntegerBits,
      },
      risk = certifyShorCoherentFaultProbabilityEnvelope(req),
      rv = verifyShorCoherentFaultProbabilityEnvelope(req, risk);
    if (!rv.certificate)
      return { status: 'Shor-risk-gate-risk-proof-withheld' as const, scope, certificate: null };
    const lower = f(rv.certificate.logicalInfidelityLower),
      upper = f(rv.certificate.logicalInfidelityUpper),
      admitted = upper.n * budget.d <= budget.n * upper.d,
      rejected = lower.n * budget.d > budget.n * lower.d;
    return {
      status: admitted
        ? ('certified-Shor-terminal-risk-budget-admitted' as const)
        : rejected
          ? ('certified-Shor-terminal-risk-budget-exceeded' as const)
          : ('Shor-terminal-risk-budget-unresolved' as const),
      scope,
      certificate: {
        planProof: plan,
        independentPlanReplay: pv,
        riskProof: risk,
        independentRiskReplay: rv,
        logicalInfidelityLower: rv.certificate.logicalInfidelityLower,
        logicalInfidelityUpper: rv.certificate.logicalInfidelityUpper,
        mathematicalPlanAdmitted: admitted,
        budgetExceededEstablished: rejected,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-risk-gate-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
