import {
  evaluateCssFiniteJointFaultMemory,
  type CssFiniteJointFaultMemoryRequest,
} from './css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from './css-finite-joint-fault-memory-replay.js';
import type { CssFiniteJointFaultDistributionRequest } from './css-finite-joint-fault-distribution.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface CssFiniteJointRoundOrderMenuRequest {
  readonly laws: readonly CssFiniteJointFaultDistributionRequest[];
  readonly orders: ReadonlyArray<readonly number[]>;
  readonly memory: CssFiniteJointFaultMemoryRequest['memory'];
  readonly distributionAlgorithm?: CssFiniteJointFaultMemoryRequest['distributionAlgorithm'];
  readonly maxJointReplayWork: number;
  readonly maxDistributionEvaluations: number;
  readonly maxTotalJointReplayReservation: number;
  readonly maxMemoryReplayTransitions: number;
  readonly maxOrderEvaluations: number;
  readonly maxTotalMemoryReplayReservation: number;
  readonly failureCriterion: 'terminal-marginal' | 'first-passage';
}
/** Complete matched menu of chronological permutations of the same declared
 * round law population, with the same deterministic decoder and recovery.
 * Order dependence is preserved rather than treating round channels as
 * commuting after intermediate syndrome-dependent correction. */
export function selectCssFiniteJointRoundOrderMenu(input: CssFiniteJointRoundOrderMenuRequest) {
  const r = structuredClone(input),
    scope =
      'complete-finite-matched-round-order-menu-under-declared-nonstationary-joint-memory' as const,
    n = r.laws.length,
    validCriterion = (x: unknown) => x === 'terminal-marginal' || x === 'first-passage';
  if (
    n < 1 ||
    n > 64 ||
    r.memory.rounds !== n ||
    r.orders.length < 1 ||
    r.orders.length > 32 ||
    !Number.isSafeInteger(r.maxOrderEvaluations) ||
    r.maxOrderEvaluations < 1 ||
    r.maxOrderEvaluations > 32 ||
    !Number.isSafeInteger(r.maxMemoryReplayTransitions) ||
    r.maxMemoryReplayTransitions < 1 ||
    r.maxMemoryReplayTransitions > 2_000_000 ||
    !Number.isSafeInteger(r.maxTotalMemoryReplayReservation) ||
    r.maxTotalMemoryReplayReservation < 1 ||
    !validCriterion(r.failureCriterion)
  )
    throw new RangeError('Invalid bounded finite round order menu');
  const seen = new Set<string>();
  for (const order of r.orders) {
    const key = order.join(',');
    if (
      order.length !== n ||
      new Set(order).size !== n ||
      order.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= n) ||
      seen.has(key)
    )
      throw new RangeError('Invalid duplicate finite law-order permutation');
    seen.add(key);
  }
  if (
    r.orders.length > r.maxOrderEvaluations ||
    r.orders.length * r.maxMemoryReplayTransitions > r.maxTotalMemoryReplayReservation
  )
    return { status: 'menu-work-budget-exhausted' as const, scope, certificate: null };
  const rows = [];
  let best: {
    order: readonly number[];
    failure: ReturnType<typeof parseExactProbabilityFraction>;
  } | null = null;
  for (const order of r.orders) {
    const laws = order.map((i) => r.laws[i]!),
      request: CssFiniteJointFaultMemoryRequest = {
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
    const p = evaluateCssFiniteJointFaultMemory(request);
    if (
      p.certificate === null ||
      verifyCssFiniteJointFaultMemory(request, p, r.maxMemoryReplayTransitions).certificate === null
    )
      return { status: 'menu-incomplete' as const, scope, certificate: null };
    const last = p.certificate.rounds.at(-1)!,
      rate =
        r.failureCriterion === 'first-passage'
          ? last.firstPassageTerminalFailure
          : last.logicalFailure,
      failure = parseExactProbabilityFraction(
        rate.numerator,
        rate.denominator,
        r.memory.maxIntegerBits,
      );
    rows.push({
      order,
      modelDigest: p.certificate.modelDigest,
      roundDistributionDigests: p.certificate.roundDistributionDigests,
      terminalFailure: last.logicalFailure,
      firstPassageFailure: last.firstPassageTerminalFailure,
    });
    if (best === null || failure.p * best.failure.q < best.failure.p * failure.q)
      best = { order, failure };
  }
  if (best === null) throw new Error('No finite round order candidate');
  return {
    status: 'selected-complete-menu' as const,
    scope,
    certificate: {
      selectedOrder: best.order,
      selectedFailure: {
        numerator: best.failure.p.toString(),
        denominator: best.failure.q.toString(),
      },
      failureCriterion: r.failureCriterion,
      rows,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
