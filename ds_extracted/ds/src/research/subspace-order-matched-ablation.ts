import {
  optimizeSubspaceFiniteDepthOrder,
  type SubspaceFiniteDepthOrderSearchRequest,
} from './subspace-finite-depth-order-search.js';
import { simulateSubspaceBasisSeededOrder } from './subspace-basis-seeded-order-simulation.js';
export interface SubspaceOrderMatchedAblationRequest extends Omit<
  SubspaceFiniteDepthOrderSearchRequest,
  'initialBasisIndices'
> {
  readonly initialBasisIndex: number;
  readonly baselineLayerGroups: ReadonlyArray<readonly number[]>;
  /** Identical gamma and per-group beta parameters in both circuits. */
  readonly angles: ReadonlyArray<{
    readonly gamma: number;
    readonly groupBetas: ReadonlyArray<{ readonly group: number; readonly beta: number }>;
  }>;
}
/** Compare a structurally selected fiber order with a fixed baseline under
 * identical canonical model, basis seed, layer group populations and angles.
 * Report actual ideal simulated outcomes; structural selection alone cannot
 * guarantee realized optimal mass or expectation improvement. */
export function compareSubspaceOrderMatchedAblation(input: SubspaceOrderMatchedAblationRequest) {
  const r = structuredClone(input);
  if (r.baselineLayerGroups.length !== r.layers || r.angles.length !== r.layers)
    throw new RangeError('Invalid matched fiber layer populations');
  const needed = new Set(r.requiredGroups);
  const angles = r.angles.map((a, i) => {
    const baseline = r.baselineLayerGroups[i]!,
      seen = new Set(baseline),
      betas = new Map(a.groupBetas.map((x) => [x.group, x.beta]));
    if (
      baseline.length !== needed.size ||
      seen.size !== needed.size ||
      a.groupBetas.length !== needed.size ||
      betas.size !== needed.size ||
      [...needed].some((g) => !seen.has(g) || !betas.has(g))
    )
      throw new RangeError('Unmatched finite-order fiber group population');
    if (
      !Number.isFinite(a.gamma) ||
      Math.abs(a.gamma) > 2 * Math.PI ||
      [...betas.values()].some((v) => !Number.isFinite(v) || Math.abs(v) > 2 * Math.PI)
    )
      throw new RangeError('Invalid matched order simulation angles');
    return { gamma: a.gamma, betas };
  });
  const scope =
    'matched-fixed-angle-ideal-basis-seeded-fiber-order-ablation-not-parameter-optimization' as const;
  const order = optimizeSubspaceFiniteDepthOrder({
    ...r,
    buildOptions: { ...r.buildOptions, objectivePrecision: 'exact-centered' },
    initialBasisIndices: [r.initialBasisIndex],
  });
  if (order.certificate === null)
    return { status: 'structural-order-withheld' as const, scope, evidence: null };
  const simulate = (groups: ReadonlyArray<readonly number[]>) =>
    simulateSubspaceBasisSeededOrder({
      ...r,
      layers: groups.map((g, i) => ({
        gamma: angles[i]!.gamma,
        mixers: g.map((group) => ({ group, beta: angles[i]!.betas.get(group)! })),
      })),
    });
  const baseline = simulate(r.baselineLayerGroups),
    selected = simulate(order.certificate.selectedLayerGroups);
  if (baseline.evidence === null || selected.evidence === null)
    return { status: 'matched-simulation-withheld' as const, scope, evidence: null };
  if (
    baseline.evidence.modelDigest !== selected.evidence.modelDigest ||
    selected.evidence.modelDigest !== order.certificate.modelDigest
  )
    throw new Error('Matched order canonical model mismatch');
  return {
    status: 'simulated-comparison' as const,
    scope,
    evidence: {
      modelDigest: order.certificate.modelDigest,
      selectedLayerGroups: order.certificate.selectedLayerGroups,
      baseline: baseline.evidence,
      selected: selected.evidence,
      globalOptimalMassDifference:
        selected.evidence.globalOptimalMass - baseline.evidence.globalOptimalMass,
      normalizedEnergyExpectationDifference:
        selected.evidence.normalizedEnergyExpectation -
        baseline.evidence.normalizedEnergyExpectation,
      realizedImprovementGuaranteed: false as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
