import {
  certifyFixedIntervalGlobalCapacityGuardedSweep,
  type FixedIntervalGlobalCapacityGuardedSweepRequest,
} from './fixed-interval-global-capacity-guarded-sweep.js';
export interface FixedIntervalGlobalCapacityGuardedOrderSearchRequest extends FixedIntervalGlobalCapacityGuardedSweepRequest {
  readonly maxOrderNodes: number;
  readonly maxOrderWork: number;
}
const count = (x: number) => {
  let v = 0;
  while (x) {
    x &= x - 1;
    v++;
  }
  return v;
};
/** For each optimal target, an excluded vertex can eventually be blocked
 * either by an included pair-conflict neighbor or by a time slab saturated
 * by K included targets. Counting all unvisited potentially blocked nodes
 * gives an optimistic exact numerator bound for every order continuation. */
export function optimizeFixedIntervalGlobalCapacityGuardedOrder(
  input: FixedIntervalGlobalCapacityGuardedOrderSearchRequest,
) {
  const r = structuredClone(input),
    scope =
      'bounded-exact-higher-order-guarded-sweep-order-probability-optimization-not-training' as const;
  if (
    !Number.isSafeInteger(r.maxOrderNodes) ||
    r.maxOrderNodes < 1 ||
    r.maxOrderNodes > 1_000_000 ||
    !Number.isSafeInteger(r.maxOrderWork) ||
    r.maxOrderWork < 1 ||
    r.maxOrderWork > 20_000_000
  )
    throw new RangeError('Invalid global guarded order search budget');
  const ref = certifyFixedIntervalGlobalCapacityGuardedSweep(r);
  if (ref.certificate === null)
    return { status: 'initial-reference-withheld' as const, scope, certificate: null };
  const p = ref.certificate,
    n = p.variables,
    full = (1 << n) - 1;
  if (n > 10) return { status: 'order-dimension-exhausted' as const, scope, certificate: null };
  const targets = p.population.filter((x) => x.welfare === p.optimum).map((x) => x.mask),
    byVertex = Array.from({ length: n }, (_, i) =>
      p.globalSlabMasks.filter((s) => (s & (1 << i)) !== 0),
    );
  const blocked = (i: number, prefix: number) =>
    (prefix & p.neighborMasks[i]!) !== 0 ||
    byVertex[i]!.some((s) => count(s & prefix) >= p.maxConcurrent);
  const initialWork = targets.length * n * (1 + n * Math.max(0, ...byVertex.map((x) => x.length)));
  if (initialWork > r.maxOrderWork)
    return { status: 'order-search-budget-exhausted' as const, scope, certificate: null };
  const possible = targets.map((mask) => {
    let value = 0;
    for (let i = 0; i < n; i++) if ((mask & (1 << i)) === 0 && blocked(i, mask)) value |= 1 << i;
    return value;
  });
  const denominator = BigInt(p.denominator);
  let best = BigInt(p.optimalProbabilityNumerator),
    bestOrder = [...p.order],
    nodes = 0,
    work = initialWork,
    pruned = 0;
  function visit(prefix: number, order: number[], counts: number[]): boolean {
    if (nodes === r.maxOrderNodes || work + targets.length > r.maxOrderWork) return false;
    nodes++;
    work += targets.length;
    let upper = 0n;
    for (const [j, b] of counts.entries())
      upper += 1n << BigInt(b + count(possible[j]! & ~prefix & full));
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
      const charge = targets.length * (1 + n * byVertex[i]!.length);
      if (work + charge > r.maxOrderWork) return false;
      work += charge;
      const next = counts.map((b, j) => b + (blocked(i, prefix & targets[j]!) ? 1 : 0));
      if (!visit(prefix | (1 << i), [...order, i], next)) return false;
    }
    return true;
  }
  if (!visit(0, [], Array<number>(targets.length).fill(0)))
    return { status: 'order-search-budget-exhausted' as const, scope, certificate: null };
  const chosen = certifyFixedIntervalGlobalCapacityGuardedSweep({ ...r, order: bestOrder });
  if (
    chosen.certificate?.modelDigest !== p.modelDigest ||
    BigInt(chosen.certificate.optimalProbabilityNumerator) !== best
  )
    throw new Error('Global guarded selected-order replay mismatch');
  return {
    status: 'certified-optimal-order' as const,
    scope,
    certificate: {
      modelDigest: p.modelDigest,
      maxConcurrent: p.maxConcurrent,
      variables: n,
      optimalTargets: targets.length,
      baselineOrder: p.order,
      baselineProbabilityNumerator: p.optimalProbabilityNumerator,
      selectedOrder: bestOrder,
      selectedProbabilityNumerator: best.toString(),
      denominator: p.denominator,
      nodes,
      work,
      pruned,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
