import {
  selectCssFiniteJointRoundOrderMenu,
  type CssFiniteJointRoundOrderMenuRequest,
} from './css-finite-joint-round-order-menu.js';
export type CssFiniteJointRoundOrderExhaustiveRequest = Omit<
  CssFiniteJointRoundOrderMenuRequest,
  'orders'
>;
/** Exact complete permutation census within the existing finite matched
 * menu budget. Factorial population is checked before allocating orders. */
export function optimizeCssFiniteJointRoundOrder(input: CssFiniteJointRoundOrderExhaustiveRequest) {
  const r = structuredClone(input),
    scope = 'complete-bounded-exhaustive-chronological-joint-memory-order-optimization' as const,
    n = r.laws.length;
  if (
    !Number.isSafeInteger(r.maxOrderEvaluations) ||
    r.maxOrderEvaluations < 1 ||
    r.maxOrderEvaluations > 32 ||
    n < 1 ||
    n > 64
  )
    throw new RangeError('Invalid exact round order exhaustive budget');
  let count = 1;
  for (let i = 2; i <= n; i++) {
    if (count > Math.floor(r.maxOrderEvaluations / i))
      return { status: 'permutation-budget-exhausted' as const, scope, certificate: null };
    count *= i;
  }
  if (count * r.maxMemoryReplayTransitions > r.maxTotalMemoryReplayReservation)
    return { status: 'permutation-budget-exhausted' as const, scope, certificate: null };
  const orders: number[][] = [];
  function visit(prefix: number[], remaining: number[]) {
    if (remaining.length === 0) {
      orders.push(prefix);
      return;
    }
    for (const i of remaining)
      visit(
        [...prefix, i],
        remaining.filter((j) => j !== i),
      );
  }
  visit(
    [],
    Array.from({ length: n }, (_, i) => i),
  );
  if (orders.length !== count) throw new Error('Exact round permutation population mismatch');
  const p = selectCssFiniteJointRoundOrderMenu({ ...r, orders });
  if (p.certificate === null)
    return { status: 'complete-menu-withheld' as const, scope, certificate: null };
  return {
    status: 'certified-optimal-permutation' as const,
    scope,
    certificate: {
      permutations: count,
      selection: p.certificate,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
