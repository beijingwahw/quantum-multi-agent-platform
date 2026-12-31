import {
  compileFixedIntervalConflictQubo,
  type FixedIntervalConflictQuboRequest,
} from './fixed-interval-conflict-qubo.js';
import { verifyFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo-replay.js';
import { optimizeFixedIntervalEligibleAssignment } from './fixed-interval-eligible-assignment.js';
export interface FixedIntervalGuardedSweepRequest extends FixedIntervalConflictQuboRequest {
  readonly order: readonly number[];
  readonly maxReplayWork: number;
  readonly maxStateWork: number;
  readonly maxStates: number;
  readonly maxTransitions: number;
}
/** Empty-seeded ordered product of guarded X rotations at beta=pi/4.
 * A target independent set has exactly one decision path: active vertices
 * contribute amplitude magnitude 1/sqrt(2), blocked vertices identity.
 * Therefore each feasible basis probability is exactly 2^(-active). */
export function certifyFixedIntervalGuardedSweep(input: FixedIntervalGuardedSweepRequest) {
  const r = structuredClone(input),
    scope =
      'exact-ideal-single-ordered-guarded-x-pi-quarter-sweep-from-empty-not-hardware' as const;
  const common = { scope, quantumAdvantageClaimAllowed: false as const };
  if (!Number.isSafeInteger(r.maxStateWork) || r.maxStateWork < 1 || r.maxStateWork > 20_000_000)
    throw new RangeError('Invalid exact guarded sweep work budget');
  const compiled = compileFixedIntervalConflictQubo(r);
  if (compiled.certificate === null)
    return { ...common, status: 'compilation-budget-exhausted' as const, certificate: null };
  const v = compiled.certificate,
    n = v.variables.length;
  if (
    r.order.length !== n ||
    new Set(r.order).size !== n ||
    r.order.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= n)
  )
    throw new RangeError('Invalid complete guarded sweep order');
  if (n > 18 || 2 ** n * (n + v.conflicts.length + 1) > r.maxStateWork)
    return { ...common, status: 'state-work-budget-exhausted' as const, certificate: null };
  const replay = verifyFixedIntervalConflictQubo(r, compiled, r.maxReplayWork);
  if (replay.status !== 'verified-exact')
    return { ...common, status: 'qubo-replay-withheld' as const, certificate: null };
  const reference = optimizeFixedIntervalEligibleAssignment(r);
  if (reference.certificate === null)
    return { ...common, status: 'classical-reference-withheld' as const, certificate: null };
  const optimum = BigInt(reference.certificate.objectiveValue),
    neighbors = Array<number>(n).fill(0),
    weights = v.variables.map((x) => -BigInt(x.linearCoefficient));
  for (const e of v.conflicts) {
    neighbors[e.i] = neighbors[e.i]! | (1 << e.j);
    neighbors[e.j] = neighbors[e.j]! | (1 << e.i);
  }
  const denominator = 1n << BigInt(n),
    populations: Array<{
      mask: number;
      value: string;
      activeDecisions: number;
      probabilityNumerator: string;
    }> = [];
  let total = 0n,
    target = 0n,
    objective = 0n,
    best: bigint | null = null;
  for (let mask = 0; mask < 2 ** n; mask++) {
    if (v.conflicts.some((e) => (mask & (1 << e.i)) !== 0 && (mask & (1 << e.j)) !== 0)) continue;
    let prefix = 0,
      active = 0,
      value = 0n;
    for (const i of r.order) {
      const selected = (mask & (1 << i)) !== 0,
        blocked = (prefix & neighbors[i]!) !== 0;
      if (blocked) {
        if (selected) throw new Error('Feasible target contains blocked vertex');
        continue;
      }
      active++;
      if (selected) {
        prefix |= 1 << i;
        value += weights[i]!;
      }
    }
    if (prefix !== mask) throw new Error('Guarded target reconstruction mismatch');
    const numerator = 1n << BigInt(n - active);
    total += numerator;
    objective += numerator * value;
    if (value === optimum) target += numerator;
    if (best === null || value > best) best = value;
    populations.push({
      mask,
      value: value.toString(),
      activeDecisions: active,
      probabilityNumerator: numerator.toString(),
    });
  }
  if (total !== denominator || best !== optimum || target <= 0n)
    throw new Error('Guarded sweep exact normalization or independent optimum mismatch');
  return {
    ...common,
    status: 'certified-exact' as const,
    certificate: {
      modelDigest: compiled.modelDigest,
      order: r.order,
      variables: n,
      feasibleStates: populations.length,
      denominator: denominator.toString(),
      feasibleProbabilityNumerator: total.toString(),
      optimalProbabilityNumerator: target.toString(),
      expectedWelfareNumerator: objective.toString(),
      optimum: optimum.toString(),
      populations,
    },
  };
}
