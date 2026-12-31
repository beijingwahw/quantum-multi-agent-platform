import {
  deriveCanonicalSubspaceKernelCosts,
  type SubspaceKernelCostDerivationRequest,
} from './subspace-kernel-budgeted-sequence.js';
import {
  certifySubspaceAnalyticShotBudget,
  type SubspaceAnalyticShotBudgetRequest,
} from './subspace-analytic-shot-budget.js';
export interface SubspaceAnalyticResourceSelectionRequest extends Omit<
  SubspaceAnalyticShotBudgetRequest,
  'layerGroups' | 'groupAngleMultipliers'
> {
  readonly allowedGroups: readonly number[];
  readonly kernelCost: SubspaceKernelCostDerivationRequest['kernelCost'];
  readonly maximumDeclaredKernelCost: number;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly layerGroups: ReadonlyArray<readonly number[]>;
    readonly groupAngleMultipliers?: ReadonlyArray<readonly number[]>;
  }>;
}
/** Select a finite declared schedule by actual compact-fiber work and a
 * rigorous sufficient analytic shot certificate. Failure to certify a shot
 * cap is not impossibility of some different angle or execution. */
export function selectSubspaceAnalyticResource(input: SubspaceAnalyticResourceSelectionRequest) {
  const r = structuredClone(input),
    scope =
      'finite-declared-kernel-cost-and-sufficient-analytic-shot-budget-selection-not-hardware' as const;
  if (
    !Number.isSafeInteger(r.maximumDeclaredKernelCost) ||
    r.maximumDeclaredKernelCost < 0 ||
    r.maximumDeclaredKernelCost > 1000000000 ||
    r.candidates.length < 1 ||
    r.candidates.length > 32 ||
    r.candidates.reduce((n, c) => n + c.layerGroups.reduce((a, g) => a + g.length, 0), 0) > 8192
  )
    throw new RangeError('Invalid bounded analytic resource selection');
  const costs = deriveCanonicalSubspaceKernelCosts({
    ...r,
    buildOptions: { ...r.buildOptions, objectivePrecision: 'exact-centered' },
  });
  if (costs.certificate === null)
    return { status: 'canonical-kernel-cost-withheld' as const, scope, certificate: null };
  const byGroup = new Map(costs.certificate.groupCosts.map((g) => [g.group, g.declaredCost])),
    ids = new Set<string>();
  type Row = {
    id: string;
    cost: number;
    sufficientShots: string;
    proof: NonNullable<ReturnType<typeof certifySubspaceAnalyticShotBudget>['certificate']>;
  };
  const rows: Array<
      Row | { id: string; reason: 'declared-cost-cap' | 'shot-cap-not-certified-sufficient' }
    > = [],
    admitted: Row[] = [];
  for (const c of r.candidates) {
    if (typeof c.id !== 'string' || !c.id.trim() || c.id.length > 256 || ids.has(c.id))
      throw new RangeError('Invalid or duplicate analytic resource order');
    ids.add(c.id);
    const groups = c.layerGroups.flat();
    if (groups.some((g) => !byGroup.has(g)))
      throw new RangeError('Analytic resource sequence contains unknown cost group');
    const cost = groups.reduce((a, g) => a + byGroup.get(g)!, 0);
    if (cost > r.maximumDeclaredKernelCost) {
      rows.push({ id: c.id, reason: 'declared-cost-cap' });
      continue;
    }
    const proof = certifySubspaceAnalyticShotBudget({
      ...r,
      layerGroups: c.layerGroups,
      ...(c.groupAngleMultipliers === undefined
        ? {}
        : { groupAngleMultipliers: c.groupAngleMultipliers }),
    });
    if (proof.certificate === null)
      return { status: 'analytic-resource-proof-withheld' as const, scope, certificate: null };
    // Objective proof uses exact-centered construction, so derive the same
    // objective mode at the resource cost boundary.
    if (proof.certificate.objectiveProof.modelDigest !== costs.certificate.modelDigest)
      throw new Error('Analytic shot certificate and kernel cost model identity mismatch');
    if (
      proof.status !== 'sufficient-declared-shot-cap' ||
      proof.certificate.sufficientShots === null
    ) {
      rows.push({ id: c.id, reason: 'shot-cap-not-certified-sufficient' });
      continue;
    }
    const row = {
      id: c.id,
      cost,
      sufficientShots: proof.certificate.sufficientShots,
      proof: proof.certificate,
    };
    rows.push(row);
    admitted.push(row);
  }
  admitted.sort((a, b) => {
    if (a.cost !== b.cost) return a.cost - b.cost;
    const d = BigInt(a.sufficientShots) - BigInt(b.sufficientShots);
    return d < 0n ? -1 : d > 0n ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return {
    status:
      admitted.length === 0
        ? ('no-certifiably-sufficient-declared-order' as const)
        : ('certified-finite-resource-selection' as const),
    scope,
    certificate: {
      modelDigest: costs.certificate.modelDigest,
      groupCosts: costs.certificate.groupCosts,
      rows,
      selected: admitted[0] ?? null,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
