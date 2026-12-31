import { boundedComplexRational } from '../../research/bounded-complex-rational.js';
import { verifyShorCoherentDoubleFaultAudit } from '../../research/shor-coherent-double-fault-audit-replay.js';
import { verifyShorCoherentSecondOrderRiskEnvelope } from '../../research/shor-coherent-second-order-risk-envelope-replay.js';
import { verifyShorTerminalRiskGatedPlan } from './shor-terminal-risk-gated-plan-replay.js';
import type {
  ShorTerminalSecondOrderRiskGateRequest,
  refineShorTerminalSecondOrderRiskGate,
} from './shor-terminal-second-order-risk-gate.js';
export type ShorTerminalSecondOrderRiskGateReport = ReturnType<
  typeof refineShorTerminalSecondOrderRiskGate
>;
/** Independently verify the original risk decision, full double fault
 * budget and refined envelope. Require a nested interval and recompute
 * exact cap admission or proven exclusion. */
export function verifyShorTerminalSecondOrderRiskGate(
  input: ShorTerminalSecondOrderRiskGateRequest,
  claimed: ShorTerminalSecondOrderRiskGateReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    o = r.originalRequest,
    A = boundedComplexRational(o.maxIntegerBits);
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    v = verifyShorTerminalRiskGatedPlan(o, r.originalDecision),
    old = r.originalDecision.certificate;
  if (!v.certificate || !old?.planProof.certificate)
    return mismatch('original decision replay withheld');
  const dv = verifyShorCoherentDoubleFaultAudit(
    { maxPairPatterns: r.maxDoubleFaultPatterns, maxIntegerBits: r.doubleFaultAuditMaxIntegerBits },
    c.doubleFaultAudit,
  );
  if (!dv.certificate) return mismatch('complete double-fault population not admitted');
  const req = {
      faultAudit: old.planProof.certificate.coherentFaultProof,
      faultAuditMaxIntegerBits: o.planning.maxIntegerBits,
      locationFaultProbabilities: o.locationFaultProbabilities,
      maxIntegerBits: o.maxIntegerBits,
      doubleFaultAudit: c.doubleFaultAudit,
      doubleFaultAuditMaxIntegerBits: r.doubleFaultAuditMaxIntegerBits,
    },
    rv = verifyShorCoherentSecondOrderRiskEnvelope(req, c.refinedRiskProof);
  if (!rv.certificate) return mismatch('second-order risk replay withheld');
  const f = (x: { numerator: number | string; denominator: number | string }) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  try {
    const lo = f(rv.certificate.logicalInfidelityLower),
      hi = f(rv.certificate.logicalInfidelityUpper),
      cap = f(o.maximumLogicalInfidelity),
      cmp = (x: typeof lo, y: typeof lo) => x.n * y.d - y.n * x.d,
      admitted = cmp(hi, cap) <= 0n,
      exceeded = cmp(lo, cap) > 0n,
      status = admitted
        ? 'certified-Shor-second-order-risk-budget-admitted'
        : exceeded
          ? 'certified-Shor-second-order-risk-budget-exceeded'
          : 'Shor-second-order-risk-budget-unresolved';
    if (
      cmp(lo, f(v.certificate.logicalInfidelityLower)) < 0n ||
      cmp(hi, f(v.certificate.logicalInfidelityUpper)) > 0n ||
      cmp(lo, hi) > 0n ||
      p.status !== status ||
      JSON.stringify([
        c.originalReplay,
        c.independentRefinedRiskReplay,
        c.logicalInfidelityLower,
        c.logicalInfidelityUpper,
        c.mathematicalPlanAdmitted,
        c.budgetExceededEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          v,
          rv,
          rv.certificate.logicalInfidelityLower,
          rv.certificate.logicalInfidelityUpper,
          admitted,
          exceeded,
          false,
        ])
    )
      return mismatch('nested risk envelope or budget decision differs');
    return {
      status: 'verified-Shor-second-order-risk-gate-decision' as const,
      certificate: {
        logicalInfidelityLower: rv.certificate.logicalInfidelityLower,
        logicalInfidelityUpper: rv.certificate.logicalInfidelityUpper,
        mathematicalPlanAdmitted: admitted,
        budgetExceededEstablished: exceeded,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'Shor-second-order-gate-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
