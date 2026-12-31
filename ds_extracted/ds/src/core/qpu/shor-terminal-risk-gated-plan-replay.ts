import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { verifyShorCoherentFaultProbabilityEnvelope } from '../../research/shor-coherent-fault-probability-envelope-replay.js';
import { verifyShorTerminalRecoveryPlanningArtifact } from './shor-terminal-recovery-planning-artifact-replay.js';
import type {
  ShorTerminalRiskGatedPlanRequest,
  compileShorTerminalRiskGatedPlan,
} from './shor-terminal-risk-gated-plan.js';
export type ShorTerminalRiskGatedPlanReport = ReturnType<typeof compileShorTerminalRiskGatedPlan>;
/** Independently replay the terminal plan and finite risk evidence and
 * classify the cap using exact rational comparisons. Distinguish a proven
 * exceeded cap from an unresolved interval; never claim hardware use. */
export function verifyShorTerminalRiskGatedPlan(
  input: ShorTerminalRiskGatedPlanRequest,
  claimed: ShorTerminalRiskGatedPlanReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maxIntegerBits),
    f = (x: { numerator: number | string; denominator: number | string }) =>
      A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  try {
    const budget = f(r.maximumLogicalInfidelity);
    if (budget.n < 0n || budget.n > budget.d)
      throw new RangeError('Invalid maximum logical infidelity');
    const pv = verifyShorTerminalRecoveryPlanningArtifact(r.planning, c.planProof);
    if (!pv.certificate || Object.is(c.planProof.certificate, null))
      return mismatch('terminal source plan replay withheld');
    const req = {
        faultAudit: c.planProof.certificate.coherentFaultProof,
        faultAuditMaxIntegerBits: r.planning.maxIntegerBits,
        locationFaultProbabilities: r.locationFaultProbabilities,
        maxIntegerBits: r.maxIntegerBits,
      },
      rv = verifyShorCoherentFaultProbabilityEnvelope(req, c.riskProof);
    if (!rv.certificate) return mismatch('finite location risk replay withheld');
    const lo = f(rv.certificate.logicalInfidelityLower),
      hi = f(rv.certificate.logicalInfidelityUpper),
      cmp = (x: typeof lo, y: typeof lo) => x.n * y.d - y.n * x.d,
      admitted = cmp(hi, budget) <= 0n,
      rejected = cmp(lo, budget) > 0n;
    const status = admitted
      ? 'certified-Shor-terminal-risk-budget-admitted'
      : rejected
        ? 'certified-Shor-terminal-risk-budget-exceeded'
        : 'Shor-terminal-risk-budget-unresolved';
    if (
      p.status !== status ||
      JSON.stringify([
        c.independentPlanReplay,
        c.independentRiskReplay,
        c.logicalInfidelityLower,
        c.logicalInfidelityUpper,
        c.mathematicalPlanAdmitted,
        c.budgetExceededEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          pv,
          rv,
          rv.certificate.logicalInfidelityLower,
          rv.certificate.logicalInfidelityUpper,
          admitted,
          rejected,
          false,
        ])
    )
      return mismatch('finite-risk cap decision or scope differs');
    return {
      status: 'verified-Shor-terminal-risk-gate-decision' as const,
      certificate: {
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
        status: 'Shor-risk-gate-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
