import {
  evaluateCssFiniteJointFaultMemory,
  type CssFiniteJointFaultMemoryRequest,
} from './css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from './css-finite-joint-fault-memory-replay.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type {
  selectCssFiniteJointRoundOrderMenu,
  CssFiniteJointRoundOrderMenuRequest,
} from './css-finite-joint-round-order-menu.js';
export type CssFiniteJointRoundOrderMenuReport = ReturnType<
  typeof selectCssFiniteJointRoundOrderMenu
>;
/** Independently replay each original order's full physical trajectory and
 * compare the transmitted exact result and minimum selection. */
export function verifyCssFiniteJointRoundOrderMenu(
  input: CssFiniteJointRoundOrderMenuRequest,
  claimed: CssFiniteJointRoundOrderMenuReport,
  maxReplayEvaluations: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    scope = 'independent-complete-finite-chronological-memory-order-menu-selection-replay' as const;
  if (
    !Number.isSafeInteger(maxReplayEvaluations) ||
    maxReplayEvaluations < 1 ||
    maxReplayEvaluations > 32 ||
    r.laws.length < 1 ||
    r.laws.length > 64 ||
    r.memory.rounds !== r.laws.length ||
    r.orders.length < 1 ||
    r.orders.length > 32
  )
    throw new RangeError('Invalid finite chronological order replay');
  if (p.certificate === null)
    return { status: 'claimed-menu-withheld' as const, scope, certificate: null };
  if (
    r.orders.length > maxReplayEvaluations ||
    r.orders.length > r.maxOrderEvaluations ||
    r.orders.length * r.maxMemoryReplayTransitions > r.maxTotalMemoryReplayReservation
  )
    return { status: 'menu-replay-budget-exhausted' as const, scope, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      scope,
      reason,
      certificate: null,
    });
  if (c.failureCriterion !== r.failureCriterion || c.rows.length !== r.orders.length)
    return mismatch('original order menu population or failure criterion');
  const seen = new Set<string>();
  let bestIndex = 0,
    best: ReturnType<typeof parseExactProbabilityFraction> | null = null;
  for (const [i, order] of r.orders.entries()) {
    const key = order.join(',');
    if (
      order.length !== r.laws.length ||
      new Set(order).size !== order.length ||
      order.some((x) => !Number.isSafeInteger(x) || x < 0 || x >= r.laws.length) ||
      seen.has(key)
    )
      throw new RangeError('Invalid original order permutation');
    seen.add(key);
    const row = c.rows[i]!,
      laws = order.map((j) => r.laws[j]!);
    const req: CssFiniteJointFaultMemoryRequest = {
      distribution: laws[0]!,
      subsequentDistributions: laws.slice(1),
      memory: r.memory,
      maxJointReplayWork: r.maxJointReplayWork,
      maxDistributionEvaluations: r.maxDistributionEvaluations,
      maxTotalJointReplayReservation: r.maxTotalJointReplayReservation,
      ...(r.distributionAlgorithm === undefined
        ? {}
        : { distributionAlgorithm: r.distributionAlgorithm }),
    };
    const result = evaluateCssFiniteJointFaultMemory(req);
    if (
      result.certificate === null ||
      verifyCssFiniteJointFaultMemory(req, result, r.maxMemoryReplayTransitions).certificate ===
        null
    )
      return { status: 'menu-physical-replay-withheld' as const, scope, certificate: null };
    const z = result.certificate,
      last = z.rounds.at(-1)!,
      rate =
        r.failureCriterion === 'first-passage'
          ? last.firstPassageTerminalFailure
          : last.logicalFailure;
    if (
      JSON.stringify(row.order) !== JSON.stringify(order) ||
      row.modelDigest !== z.modelDigest ||
      JSON.stringify(row.roundDistributionDigests) !== JSON.stringify(z.roundDistributionDigests) ||
      JSON.stringify(row.terminalFailure) !== JSON.stringify(last.logicalFailure) ||
      JSON.stringify(row.firstPassageFailure) !== JSON.stringify(last.firstPassageTerminalFailure)
    )
      return mismatch('transmitted order result differs from independent full memory replay');
    const v = parseExactProbabilityFraction(
      rate.numerator,
      rate.denominator,
      r.memory.maxIntegerBits,
    );
    if (best === null || v.p * best.q < best.p * v.q) {
      best = v;
      bestIndex = i;
    }
  }
  if (
    best === null ||
    JSON.stringify(c.selectedOrder) !== JSON.stringify(r.orders[bestIndex]) ||
    c.selectedFailure.numerator !== best.p.toString() ||
    c.selectedFailure.denominator !== best.q.toString()
  )
    return mismatch('forged optimal order or failure coefficient');
  return {
    status: 'verified-complete-menu' as const,
    scope,
    certificate: {
      selectedOrder: c.selectedOrder,
      selectedFailure: c.selectedFailure,
      orders: r.orders.length,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
