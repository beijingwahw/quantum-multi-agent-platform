import {
  certifyFixedIntervalGuardedSweep,
  type FixedIntervalGuardedSweepRequest,
} from './fixed-interval-guarded-sweep.js';
import { compileFixedIntervalConflictQubo } from './fixed-interval-conflict-qubo.js';
export interface FixedIntervalGuardedOrderSearchRequest extends FixedIntervalGuardedSweepRequest {
  readonly maxOrderNodes: number;
  readonly maxOrderWork: number;
}
/** For each optimal feasible target S, probability numerator is 2^b(S),
 * where b counts excluded vertices blocked by earlier selected neighbors.
 * At a prefix, allowing every still-unvisited vertex adjacent to S to be
 * blocked is an optimistic exact upper bound. Sum across targets and cap
 * at 2^n; branch-and-bound certifies the best permutation when complete. */
export function optimizeFixedIntervalGuardedOrder(input: FixedIntervalGuardedOrderSearchRequest) {
  const r = structuredClone(input),
    scope =
      'bounded-exact-guarded-fair-sweep-order-optimal-probability-not-variational-training' as const;
  const common = { scope, quantumAdvantageClaimAllowed: false as const };
  if (
    !Number.isSafeInteger(r.maxOrderNodes) ||
    r.maxOrderNodes < 1 ||
    r.maxOrderNodes > 1_000_000 ||
    !Number.isSafeInteger(r.maxOrderWork) ||
    r.maxOrderWork < 1 ||
    r.maxOrderWork > 20_000_000
  )
    throw new RangeError('Invalid exact guarded order search budget');
  const initial = certifyFixedIntervalGuardedSweep(r);
  if (initial.certificate === null)
    return { ...common, status: 'initial-reference-withheld' as const, certificate: null };
  const p = initial.certificate,
    n = p.variables;
  if (n > 10) return { ...common, status: 'order-dimension-exhausted' as const, certificate: null };
  const compiled = compileFixedIntervalConflictQubo(r);
  if (compiled.certificate === null || compiled.modelDigest !== p.modelDigest)
    throw new Error('Guarded order model identity mismatch');
  const neighbors = Array<number>(n).fill(0);
  for (const e of compiled.certificate.conflicts) {
    neighbors[e.i] = neighbors[e.i]! | (1 << e.j);
    neighbors[e.j] = neighbors[e.j]! | (1 << e.i);
  }
  const targets = p.populations.filter((x) => x.value === p.optimum).map((x) => x.mask),
    possible = targets.map(
      (mask) => neighbors.reduce((a, b, i) => ((mask & (1 << i)) !== 0 ? a | b : a), 0) & ~mask,
    );
  const denominator = BigInt(p.denominator),
    full = (1 << n) - 1;
  const popcount = (x: number) => {
    let count = 0;
    while (x) {
      x &= x - 1;
      count++;
    }
    return count;
  };
  let best = BigInt(p.optimalProbabilityNumerator),
    bestOrder = [...p.order],
    nodes = 0,
    work = 0,
    pruned = 0;
  function visit(prefix: number, order: number[], blocked: number[]): boolean {
    if (nodes === r.maxOrderNodes || work + targets.length > r.maxOrderWork) {
      return false;
    }
    nodes++;
    work += targets.length;
    let upper = 0n;
    for (const [j, b] of blocked.entries())
      upper += 1n << BigInt(b + popcount(possible[j]! & ~prefix & full));
    if (upper > denominator) upper = denominator;
    if (upper <= best) {
      pruned++;
      return true;
    }
    if (prefix === full) {
      best = upper;
      bestOrder = [...order];
      return true;
    }
    for (let i = 0; i < n; i++) {
      if ((prefix & (1 << i)) !== 0) continue;
      if (work + targets.length > r.maxOrderWork) {
        return false;
      }
      work += targets.length;
      const next = blocked.map(
        (b, j) => b + ((prefix & targets[j]! & neighbors[i]!) !== 0 ? 1 : 0),
      );
      if (!visit(prefix | (1 << i), [...order, i], next)) return false;
    }
    return true;
  }
  if (!visit(0, [], Array<number>(targets.length).fill(0)))
    return { ...common, status: 'order-search-budget-exhausted' as const, certificate: null };
  const selected = certifyFixedIntervalGuardedSweep({ ...r, order: bestOrder });
  if (
    selected.certificate === null ||
    BigInt(selected.certificate.optimalProbabilityNumerator) !== best ||
    selected.certificate.modelDigest !== p.modelDigest
  )
    throw new Error('Exact selected guarded order independent probability replay mismatch');
  return {
    ...common,
    status: 'certified-optimal-order' as const,
    certificate: {
      modelDigest: p.modelDigest,
      variables: n,
      optimalTargets: targets.length,
      baselineOrder: p.order,
      baselineOptimalProbabilityNumerator: p.optimalProbabilityNumerator,
      selectedOrder: bestOrder,
      selectedOptimalProbabilityNumerator: best.toString(),
      denominator: p.denominator,
      nodes,
      work,
      pruned,
    },
  };
}
