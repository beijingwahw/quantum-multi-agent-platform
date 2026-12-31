import {
  compileFixedIntervalGlobalCapacityQubo,
  type FixedIntervalGlobalCapacityQuboRequest,
} from './fixed-interval-global-capacity-qubo.js';
import { verifyFixedIntervalGlobalCapacityQubo } from './fixed-interval-global-capacity-qubo-replay.js';
import { optimizeFixedIntervalEligibleAssignment } from './fixed-interval-eligible-assignment.js';
export interface FixedIntervalGlobalCapacityGuardedSweepRequest extends FixedIntervalGlobalCapacityQuboRequest {
  readonly order: readonly number[];
  readonly maxBaseReplayWork: number;
  readonly maxPolynomialReplayWork: number;
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxSweepWork: number;
}
/** Empty-seeded guarded fair-X sweep on the original variable population.
 * The additional guard forbids an insertion if any active time-slab set
 * containing that variable already has K selected others. This guard is
 * independent of the flipped bit, so it defines symmetric basis pairs.
 * Every feasible target retains its unique positive-probability path. */
export function certifyFixedIntervalGlobalCapacityGuardedSweep(
  input: FixedIntervalGlobalCapacityGuardedSweepRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-ideal-fair-guarded-sweep-higher-order-global-capacity-no-slack-qubits' as const;
  if (!Number.isSafeInteger(r.maxSweepWork) || r.maxSweepWork < 1 || r.maxSweepWork > 20_000_000)
    throw new RangeError('Invalid bounded global guarded sweep work');
  const p = compileFixedIntervalGlobalCapacityQubo(r);
  if (p.certificate === null)
    return { status: 'global-graph-withheld' as const, scope, certificate: null };
  if (
    verifyFixedIntervalGlobalCapacityQubo(r, p, r.maxBaseReplayWork, r.maxPolynomialReplayWork)
      .status !== 'verified-exact'
  )
    return { status: 'global-graph-replay-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = c.baseVariables.length;
  if (
    r.order.length !== n ||
    new Set(r.order).size !== n ||
    r.order.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= n)
  )
    throw new RangeError('Invalid global guarded sweep order');
  const incidence = c.constraints.reduce((s, x) => s + x.activeVariables.length, 0);
  if (
    n > 18 ||
    2 ** n * (n + c.baseConflicts.length + n * (c.constraints.length + incidence) + 1) >
      r.maxSweepWork
  )
    return { status: 'sweep-work-budget-exhausted' as const, scope, certificate: null };
  const reference = optimizeFixedIntervalEligibleAssignment(r);
  if (reference.certificate === null)
    return { status: 'classical-reference-withheld' as const, scope, certificate: null };
  if (reference.certificate.modelDigest !== c.modelDigest)
    throw new Error('Global guarded reference model mismatch');
  const optimum = BigInt(reference.certificate.objectiveValue),
    neighbor = Array<number>(n).fill(0),
    weights = c.baseVariables.map((v) => -BigInt(v.linearCoefficient));
  for (const e of c.baseConflicts) {
    neighbor[e.i] = neighbor[e.i]! | (1 << e.j);
    neighbor[e.j] = neighbor[e.j]! | (1 << e.i);
  }
  const slabs = c.constraints.map((x) => x.activeVariables.reduce((mask, i) => mask | (1 << i), 0)),
    perVertex = Array.from({ length: n }, (_, i) =>
      slabs.filter((mask) => (mask & (1 << i)) !== 0),
    );
  const count = (x: number) => {
    let v = 0;
    while (x) {
      x &= x - 1;
      v++;
    }
    return v;
  };
  const denominator = 1n << BigInt(n);
  let total = 0n,
    target = 0n,
    expected = 0n,
    best: bigint | null = null;
  const population: Array<{
    mask: number;
    welfare: string;
    activeDecisions: number;
    probabilityNumerator: string;
  }> = [];
  for (let mask = 0; mask < 2 ** n; mask++) {
    if (
      c.baseConflicts.some((e) => (mask & (1 << e.i)) !== 0 && (mask & (1 << e.j)) !== 0) ||
      slabs.some((s) => count(s & mask) > r.maxConcurrent)
    )
      continue;
    let prefix = 0,
      active = 0,
      welfare = 0n;
    for (const i of r.order) {
      const selected = (mask & (1 << i)) !== 0,
        blocked =
          (prefix & neighbor[i]!) !== 0 ||
          perVertex[i]!.some((s) => count(s & prefix) >= r.maxConcurrent);
      if (blocked) {
        if (selected) throw new Error('Global constrained target unexpectedly blocked');
        continue;
      }
      active++;
      if (selected) {
        prefix |= 1 << i;
        welfare += weights[i]!;
      }
    }
    if (prefix !== mask) throw new Error('Global guarded mask reconstruction mismatch');
    const numerator = 1n << BigInt(n - active);
    total += numerator;
    expected += numerator * welfare;
    if (welfare === optimum) target += numerator;
    if (best === null || welfare > best) best = welfare;
    population.push({
      mask,
      welfare: welfare.toString(),
      activeDecisions: active,
      probabilityNumerator: numerator.toString(),
    });
  }
  if (total !== denominator || best !== optimum || target <= 0n)
    throw new Error('Global guarded exact population normalization or optimum mismatch');
  return {
    status: 'certified-exact' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      maxConcurrent: c.maxConcurrent,
      variables: n,
      expandedQuboVariables: c.expandedVariables,
      order: r.order,
      neighborMasks: neighbor,
      globalSlabMasks: slabs,
      feasibleStates: population.length,
      denominator: denominator.toString(),
      optimalProbabilityNumerator: target.toString(),
      expectedWelfareNumerator: expected.toString(),
      optimum: optimum.toString(),
      population,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
