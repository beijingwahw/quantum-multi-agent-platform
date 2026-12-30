import {
  optimizeSubspaceBudgetedFiberSequence,
  type SubspaceBudgetedFiberSequenceRequest,
} from './subspace-budgeted-fiber-sequence.js';
import { certifySubspaceFiniteDepthAccessibility } from './subspace-finite-depth-accessibility.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface SubspaceMinimumStructuralQualityCostRequest extends SubspaceBudgetedFiberSequenceRequest {
  readonly minimumNormalizedReachableQuality: {
    readonly numerator: string;
    readonly denominator: string;
  };
}
/** Minimum declared sequence cost for a specified exact normalized structural
 * reachable energy target, replaying the first accepted Pareto witness. */
export function selectSubspaceMinimumStructuralQualityCost(
  input: SubspaceMinimumStructuralQualityCostRequest,
) {
  const r = structuredClone(input),
    target = parseExactProbabilityFraction(
      r.minimumNormalizedReachableQuality.numerator,
      r.minimumNormalizedReachableQuality.denominator,
      256,
    );
  const search = optimizeSubspaceBudgetedFiberSequence(r),
    scope =
      'minimum-declared-cost-to-exact-structural-reachable-quality-target-not-realized-optimization' as const;
  if (search.certificate === null)
    return { status: 'frontier-proof-withheld' as const, scope, certificate: null };
  const structural = search.certificate.structural,
    min = BigInt(structural.globalMinimumEnergyUnits),
    max = BigInt(structural.globalMaximumEnergyUnits),
    span = max - min;
  const frontier = search.certificate.costQualityFrontier;
  const point = frontier.find(
    (p) => (max - BigInt(p.bestEnergyUnits)) * target.q >= target.p * span,
  );
  if (point === undefined)
    return {
      status: 'no-declared-cost-achieves-target' as const,
      scope,
      certificate: { target: r.minimumNormalizedReachableQuality, frontier, selected: null },
    };
  const replay = certifySubspaceFiniteDepthAccessibility({
    ...r,
    layerGroups: [point.groupSequence],
  });
  if (replay.certificate === null)
    return { status: 'selected-quality-witness-withheld' as const, scope, certificate: null };
  if (
    replay.certificate.modelDigest !== search.certificate.modelDigest ||
    replay.certificate.final.bestEnergyUnits !== point.bestEnergyUnits ||
    replay.certificate.final.reachableBasisCount !== point.reachableBasisCount
  )
    throw new Error('Minimum quality cost witness replay mismatch');
  return {
    status: 'certified-minimum-declared-cost' as const,
    scope,
    certificate: {
      target: r.minimumNormalizedReachableQuality,
      flatObjective: span === 0n,
      frontier,
      selected: {
        declaredCost: point.declaredCost,
        groupSequence: point.groupSequence,
        structural: replay.certificate,
      },
      quantumOptimizationOrControllabilityCertified: false as const,
    },
  };
}
