import {
  deriveCanonicalSubspaceKernelCosts,
  type SubspaceKernelBudgetedSequenceRequest,
} from './subspace-kernel-budgeted-sequence.js';
import { searchSubspaceStructuralTargetCost } from './subspace-structural-target-cost-search.js';
export interface SubspaceKernelTargetCostRequest extends SubspaceKernelBudgetedSequenceRequest {
  readonly minimumNormalizedReachableQuality: {
    readonly numerator: string;
    readonly denominator: string;
  };
}
/** Use independently derived actual compact fiber cardinality costs in the
 * exact target-directed structural search; no full budget frontier needed. */
export function selectSubspaceKernelTargetCost(input: SubspaceKernelTargetCostRequest) {
  const r = structuredClone(input),
    derived = deriveCanonicalSubspaceKernelCosts(r);
  const scope =
    'actual-canonical-compact-kernel-cost-target-directed-structural-quality-not-hardware-time' as const;
  if (derived.certificate === null)
    return { status: 'canonical-cost-withheld' as const, scope, certificate: null };
  const result = searchSubspaceStructuralTargetCost({
    ...r,
    groupCosts: derived.certificate.groupCosts.map((g) => ({
      group: g.group,
      declaredCost: g.declaredCost,
    })),
  });
  if (result.certificate === null) return { status: result.status, scope, certificate: null };
  if (result.certificate.structural.modelDigest !== derived.certificate.modelDigest)
    throw new Error('Kernel target search canonical model mismatch');
  const cost = new Map(derived.certificate.groupCosts.map((g) => [g.group, g.declaredCost]));
  if (
    result.certificate.groupSequence.reduce((sum, g) => sum + cost.get(g)!, 0) !==
    result.certificate.declaredCost
  )
    throw new Error('Kernel target selected witness cost mismatch');
  return {
    status: 'certified-minimum-declared-kernel-target-cost' as const,
    scope,
    certificate: {
      groupCosts: derived.certificate.groupCosts,
      targetSearch: result.certificate,
      quantumHardwareCostClaimAllowed: false as const,
    },
  };
}
