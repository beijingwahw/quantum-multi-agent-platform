import {
  optimizeFixedIntervalGlobalCapacityGuardedOrder,
  type FixedIntervalGlobalCapacityGuardedOrderSearchRequest,
} from './fixed-interval-global-capacity-guarded-order-search.js';
import { compileFixedIntervalGlobalCapacityGuardedLogicalSweep } from './fixed-interval-global-capacity-guarded-logical-compile.js';
import { verifyFixedIntervalGlobalCapacityGuardedLogicalSweep } from './fixed-interval-global-capacity-guarded-logical-replay.js';
import {
  certifyExactIndependentShotMinimum,
  type ExactIndependentShotMinimumRequest,
} from './exact-independent-shot-minimum.js';
export interface FixedIntervalGlobalCapacityGuardedShotCostRequest {
  readonly schedule: FixedIntervalGlobalCapacityGuardedOrderSearchRequest;
  readonly maxWalshWork: number;
  readonly maxLogicalGates: number;
  readonly maxGateReplayWork: number;
  readonly shotPolicy: Omit<ExactIndependentShotMinimumRequest, 'perShotSuccess'>;
}
/** Match the same globally feasible optimal target population under plain
 * fair X, baseline global guard and exact selected global guard. Reconcile
 * exact sufficient preparations with verified signed logical gate counts. */
export function compareFixedIntervalGlobalCapacityGuardedShotCost(
  input: FixedIntervalGlobalCapacityGuardedShotCostRequest,
) {
  const r = structuredClone(input),
    scope =
      'matched-global-capacity-ideal-preparation-count-and-verified-Walsh-logical-gate-cost' as const;
  const p = optimizeFixedIntervalGlobalCapacityGuardedOrder(r.schedule);
  if (p.certificate === null)
    return { status: 'order-reference-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    base = { ...r.schedule, maxWalshWork: r.maxWalshWork, maxLogicalGates: r.maxLogicalGates };
  const first = { ...base, order: c.baselineOrder },
    second = { ...base, order: c.selectedOrder },
    a = compileFixedIntervalGlobalCapacityGuardedLogicalSweep(first),
    b = compileFixedIntervalGlobalCapacityGuardedLogicalSweep(second);
  if (a.certificate === null || b.certificate === null)
    return { status: 'logical-compilation-withheld' as const, scope, certificate: null };
  if (
    a.certificate.modelDigest !== c.modelDigest ||
    b.certificate.modelDigest !== c.modelDigest ||
    JSON.stringify(a.certificate.resources) !== JSON.stringify(b.certificate.resources)
  )
    throw new Error('Matched higher-order logical resource identity mismatch');
  if (
    verifyFixedIntervalGlobalCapacityGuardedLogicalSweep(first, a, r.maxGateReplayWork).status !==
      'verified-exact-logical' ||
    verifyFixedIntervalGlobalCapacityGuardedLogicalSweep(second, b, r.maxGateReplayWork).status !==
      'verified-exact-logical'
  )
    return { status: 'logical-replay-withheld' as const, scope, certificate: null };
  const n = c.variables;
  const arms = [
    {
      name: 'plain-fair-X',
      order: null,
      numerator: String(c.optimalTargets),
      resources: { h: 2 * n, cx: 0, rz: n, total: 3 * n },
    },
    {
      name: 'global-guarded-baseline',
      order: c.baselineOrder,
      numerator: c.baselineProbabilityNumerator,
      resources: a.certificate.resources,
    },
    {
      name: 'global-guarded-selected',
      order: c.selectedOrder,
      numerator: c.selectedProbabilityNumerator,
      resources: b.certificate.resources,
    },
  ].map((arm) => {
    const rate = { numerator: arm.numerator, denominator: c.denominator },
      proof = certifyExactIndependentShotMinimum({ ...r.shotPolicy, perShotSuccess: rate }),
      count = proof.certificate?.minimumShots ?? null;
    const cost =
      count === null
        ? null
        : {
            h: (BigInt(arm.resources.h) * BigInt(count)).toString(),
            cx: (BigInt(arm.resources.cx) * BigInt(count)).toString(),
            rz: (BigInt(arm.resources.rz) * BigInt(count)).toString(),
            total: (BigInt(arm.resources.total) * BigInt(count)).toString(),
          };
    return {
      ...arm,
      idealSuccessRate: rate,
      shotStatus: proof.status,
      minimumPreparations: count,
      logicalGateTotals: cost,
    };
  });
  return {
    status: 'compared' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      maxConcurrent: c.maxConcurrent,
      arms,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
