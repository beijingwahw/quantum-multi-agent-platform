import {
  certifyFixedIntervalGuardedRobustPreparation,
  type FixedIntervalGuardedRobustPreparationRequest,
} from './fixed-interval-guarded-robust-preparation.js';
export interface FixedIntervalGuardedRobustOrderMenuRequest {
  readonly preparation: FixedIntervalGuardedRobustPreparationRequest;
  readonly orders: ReadonlyArray<readonly number[]>;
  readonly maxOrderEvaluations: number;
  readonly maxTotalDeclaredCohortEvaluations: number;
}
/** Evaluate a declared finite matched order menu with exactly the same
 * circuit-duration, typed factory and conditional fault policies. Select by
 * the robust per-preparation success lower bound, not ideal mass alone. */
export function selectFixedIntervalGuardedRobustOrderMenu(
  input: FixedIntervalGuardedRobustOrderMenuRequest,
) {
  const r = structuredClone(input),
    scope =
      'complete-finite-matched-guarded-order-menu-under-conditional-compiled-fault-and-supply-model' as const;
  if (
    !Number.isSafeInteger(r.maxOrderEvaluations) ||
    r.maxOrderEvaluations < 1 ||
    r.maxOrderEvaluations > 32 ||
    !Number.isSafeInteger(r.maxTotalDeclaredCohortEvaluations) ||
    r.maxTotalDeclaredCohortEvaluations < 1 ||
    r.maxTotalDeclaredCohortEvaluations > 2048 ||
    r.orders.length < 1 ||
    r.orders.length > 32
  )
    throw new RangeError('Invalid bounded robust order menu');
  const n = r.preparation.ideal.order.length,
    seen = new Set<string>();
  for (const order of r.orders) {
    const key = order.join(',');
    if (
      order.length !== n ||
      new Set(order).size !== n ||
      order.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= n) ||
      seen.has(key)
    )
      throw new RangeError('Invalid or duplicate matched guarded order');
    seen.add(key);
  }
  const declared = r.orders.length * r.preparation.factory.maxCohortEvaluations;
  if (r.orders.length > r.maxOrderEvaluations || declared > r.maxTotalDeclaredCohortEvaluations)
    return { status: 'menu-work-budget-exhausted' as const, scope, certificate: null };
  const rows = r.orders.map((order) => ({
    order,
    report: certifyFixedIntervalGuardedRobustPreparation({
      ...r.preparation,
      ideal: { ...r.preparation.ideal, order },
      factory: { ...r.preparation.factory, schedule: { ...r.preparation.factory.schedule, order } },
    }),
  }));
  if (rows.some((x) => x.report.certificate === null))
    return { status: 'menu-incomplete' as const, scope, certificate: null };
  const digest = rows[0]!.report.certificate!.modelDigest;
  if (rows.some((x) => x.report.certificate?.modelDigest !== digest))
    throw new Error('Matched robust order problem identity mismatch');
  let best = 0;
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i]!.report.certificate!.optimalProbabilityLower,
      b = rows[best]!.report.certificate!.optimalProbabilityLower;
    if (BigInt(a.numerator) * BigInt(b.denominator) > BigInt(b.numerator) * BigInt(a.denominator))
      best = i;
  }
  const selected = rows[best]!.report.certificate!;
  return {
    status: 'selected-complete-menu' as const,
    scope,
    certificate: {
      modelDigest: digest,
      selectedOrder: rows[best]!.order,
      selectedProgramDigest: selected.programDigest,
      selectedOptimalProbabilityLower: selected.optimalProbabilityLower,
      selectedSufficientPreparationCount: selected.sufficientPreparationCount,
      declaredCohortEvaluationBudget: declared,
      rows: rows.map((x) => ({
        order: x.order,
        programDigest: x.report.certificate!.programDigest,
        idealOptimalProbability: x.report.certificate!.idealOptimalProbability,
        totalFaultUnionUpper: x.report.certificate!.totalFaultUnionUpper,
        optimalProbabilityLower: x.report.certificate!.optimalProbabilityLower,
        sufficientPreparationCount: x.report.certificate!.sufficientPreparationCount,
      })),
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
