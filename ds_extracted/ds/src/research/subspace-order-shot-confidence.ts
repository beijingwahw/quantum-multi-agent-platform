import {
  simulateSubspaceOrderFiniteShotAblation,
  type SubspaceOrderFiniteShotAblationRequest,
} from './subspace-order-finite-shot-ablation.js';
import {
  certifyExactTwoSimulationRateConfidence,
  type ExactTwoSimulationRateConfidenceRequest,
} from './exact-two-simulation-rate-confidence.js';
export interface SubspaceOrderShotConfidenceRequest extends Omit<
  ExactTwoSimulationRateConfidenceRequest,
  'baseline' | 'selected'
> {
  readonly ablation: SubspaceOrderFiniteShotAblationRequest;
}
/** Actual fixed matched numeric shot populations feed one shared exact
 * simultaneous two-rate confidence calculation. */
export function certifySubspaceOrderShotConfidence(input: SubspaceOrderShotConfidenceRequest) {
  const r = structuredClone(input),
    shot = simulateSubspaceOrderFiniteShotAblation(r.ablation),
    scope =
      'simultaneous-declared-fixed-n-numerical-born-weight-shot-interval-not-hardware-or-advantage' as const;
  if (shot.evidence === null)
    return { status: 'shot-population-withheld' as const, scope, certificate: null };
  const e = certifyExactTwoSimulationRateConfidence({
    ...r,
    baseline: shot.evidence.baseline,
    selected: shot.evidence.selected,
  });
  if (e.certificate === null) return { status: e.status, scope, certificate: null };
  return {
    status: e.status,
    scope,
    certificate: {
      recordDigest: shot.evidence.recordDigest,
      modelDigest: shot.evidence.modelDigest,
      ...e.certificate,
    },
  };
}
