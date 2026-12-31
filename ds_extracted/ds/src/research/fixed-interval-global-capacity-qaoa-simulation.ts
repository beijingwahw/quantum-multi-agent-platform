import { QuantumStateVector } from '../core/quantum-optimizer.js';
import { roundExactBinary64Units } from '../utils/exact-binary64.js';
import {
  compileFixedIntervalGlobalCapacityQubo,
  type FixedIntervalGlobalCapacityQuboRequest,
} from './fixed-interval-global-capacity-qubo.js';
import { verifyFixedIntervalGlobalCapacityQubo } from './fixed-interval-global-capacity-qubo-replay.js';
import { optimizeFixedIntervalEligibleAssignment } from './fixed-interval-eligible-assignment.js';
export interface FixedIntervalGlobalCapacityQaoaSimulationRequest extends FixedIntervalGlobalCapacityQuboRequest {
  readonly maxBaseReplayWork: number;
  readonly maxPolynomialReplayWork: number;
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly gamma: readonly number[];
  readonly beta: readonly number[];
  readonly maxSimulatorWork: number;
}
/** Verify the entire expanded slack energy spectrum against the independent
 * global-capacity chronological optimum, then run actual fixed-angle
 * project statevector QAOA. Distinguish raw base feasibility, base optimum,
 * and complete expanded ground-state mass; no repair or training. */
export function simulateFixedIntervalGlobalCapacityQaoa(
  input: FixedIntervalGlobalCapacityQaoaSimulationRequest,
) {
  const r = structuredClone(input),
    scope =
      'actual-fixed-angle-expanded-global-capacity-QUBO-statevector-not-training-or-hardware' as const;
  if (
    r.gamma.length < 1 ||
    r.gamma.length > 16 ||
    r.gamma.length !== r.beta.length ||
    [...r.gamma, ...r.beta].some((x) => !Number.isFinite(x) || Math.abs(x) > 1e6) ||
    !Number.isSafeInteger(r.maxSimulatorWork) ||
    r.maxSimulatorWork < 1 ||
    r.maxSimulatorWork > 20_000_000
  )
    throw new RangeError('Invalid bounded global interval QAOA simulation');
  const compiled = compileFixedIntervalGlobalCapacityQubo(r);
  if (compiled.certificate === null)
    return { status: 'compilation-withheld' as const, scope, certificate: null };
  if (
    verifyFixedIntervalGlobalCapacityQubo(
      r,
      compiled,
      r.maxBaseReplayWork,
      r.maxPolynomialReplayWork,
    ).status !== 'verified-exact'
  )
    return { status: 'compiler-replay-withheld' as const, scope, certificate: null };
  const c = compiled.certificate,
    n = c.expandedVariables;
  const dimension = 2 ** n,
    classificationWork =
      c.baseVariables.length +
      c.baseConflicts.length +
      c.constraints.reduce((s, x) => s + x.activeVariables.length + x.slack.length, 0);
  if (
    n > 14 ||
    dimension * (n + c.quadratic.length + classificationWork + r.gamma.length * (n + 1) + 1) >
      r.maxSimulatorWork
  )
    return { status: 'simulation-work-budget-exhausted' as const, scope, certificate: null };
  const reference = optimizeFixedIntervalEligibleAssignment(r);
  if (reference.certificate === null)
    return { status: 'classical-reference-withheld' as const, scope, certificate: null };
  if (reference.certificate.modelDigest !== c.modelDigest)
    throw new Error('Global interval reference identity mismatch');
  const optimum = BigInt(reference.certificate.objectiveValue),
    linear = c.linear.map(BigInt),
    edges = c.quadratic.map((e) => ({ ...e, v: BigInt(e.coefficient) }));
  const energies = Array<bigint>(dimension),
    feasible = new Uint8Array(dimension),
    optimal = new Uint8Array(dimension),
    tight = new Uint8Array(dimension);
  const bit = (mask: number, i: number) => (mask & (1 << i)) !== 0;
  let low: bigint | null = null,
    high: bigint | null = null;
  for (let mask = 0; mask < dimension; mask++) {
    let energy = BigInt(c.constant),
      welfare = 0n;
    for (const [i, v] of linear.entries()) if (bit(mask, i)) energy += v;
    for (const e of edges) if (bit(mask, e.i) && bit(mask, e.j)) energy += e.v;
    for (const v of c.baseVariables) if (bit(mask, v.i)) welfare -= BigInt(v.linearCoefficient);
    const hard =
      !c.baseConflicts.some((e) => bit(mask, e.i) && bit(mask, e.j)) &&
      c.constraints.every(
        (x) => x.activeVariables.filter((i) => bit(mask, i)).length <= c.maxConcurrent,
      );
    const slack = c.constraints.every(
      (x) =>
        x.activeVariables.filter((i) => bit(mask, i)).length +
          x.slack.reduce((s, v) => s + (bit(mask, v.i) ? v.weight : 0), 0) ===
        c.maxConcurrent,
    );
    feasible[mask] = hard ? 1 : 0;
    optimal[mask] = hard && welfare === optimum ? 1 : 0;
    tight[mask] = hard && slack ? 1 : 0;
    energies[mask] = energy;
    if (low === null || energy < low) low = energy;
    if (high === null || energy > high) high = energy;
  }
  if (low === null || high === null || low !== -optimum)
    throw new Error('Global interval QUBO spectrum disagrees with capped classical optimum');
  let grounds = 0;
  for (const [i, e] of energies.entries())
    if (e === low) {
      grounds++;
      if (optimal[i] !== 1 || tight[i] !== 1)
        throw new Error('Global interval QUBO ground lacks exact feasible slack witness');
    }
  const lo = low,
    span = high - low,
    seen = new Map<number, bigint>(),
    normalized = new Float64Array(dimension);
  for (const [i, e] of energies.entries()) {
    const value = span === 0n ? 0 : roundExactBinary64Units((e - lo) << 1074n, span);
    if (value === null) throw new Error('Global interval exact energy normalization failed');
    const old = seen.get(value);
    if (old !== undefined && old !== e)
      return { status: 'normalization-order-withheld' as const, scope, certificate: null };
    seen.set(value, e);
    normalized[i] = value;
  }
  let probabilities: Float64Array;
  if (n === 0) probabilities = Float64Array.of(1);
  else {
    const state = new QuantumStateVector(n);
    state.setUniformSuperposition();
    for (const [i, gamma] of r.gamma.entries()) {
      state.applyCostPhase(gamma, normalized);
      state.applyMixer(r.beta[i]!);
    }
    probabilities = state.probabilities();
  }
  let total = 0,
    rawFeasible = 0,
    rawOptimal = 0,
    expandedGround = 0,
    slackFeasible = 0;
  for (const [i, mass] of probabilities.entries()) {
    if (!Number.isFinite(mass) || mass < 0)
      throw new Error('Invalid global interval numerical Born mass');
    total += mass;
    if (feasible[i] === 1) rawFeasible += mass;
    if (optimal[i] === 1) rawOptimal += mass;
    if (tight[i] === 1) slackFeasible += mass;
    if (energies[i] === lo) expandedGround += mass;
  }
  if (Math.abs(total - 1) > 1e-10)
    throw new Error('Global interval numerical Born mass not normalized');
  return {
    status: 'simulated-exact-reference' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      baseVariables: c.baseVariables.length,
      expandedVariables: n,
      groundEnergy: lo.toString(),
      exactClassicalOptimum: optimum.toString(),
      groundStates: grounds,
      numericalTotalMass: total,
      numericalRawFeasibleMass: rawFeasible,
      numericalRawOptimalMass: rawOptimal,
      numericalSlackFeasibleMass: slackFeasible,
      numericalExpandedGroundMass: expandedGround,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
