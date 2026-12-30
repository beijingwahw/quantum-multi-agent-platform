import {
  optimizeSubspaceFiniteDepthOrder,
  type SubspaceFiniteDepthOrderSearchRequest,
} from './subspace-finite-depth-order-search.js';
import { selectSubspaceBasisSeededAngleGrid } from './subspace-basis-seeded-angle-grid.js';
export interface SubspaceMatchedOrderAngleGridRequest extends Omit<
  SubspaceFiniteDepthOrderSearchRequest,
  'initialBasisIndices'
> {
  readonly initialBasisIndex: number;
  readonly baselineLayerGroups: ReadonlyArray<readonly number[]>;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly angles: ReadonlyArray<{
      readonly gamma: number;
      readonly groupBetas: ReadonlyArray<{ readonly group: number; readonly beta: number }>;
    }>;
  }>;
  readonly maxEvaluationsPerOrder: number;
}
/** Both structural selected and explicit baseline order independently choose
 * from exactly the same complete finite angle menu keyed by group identities,
 * using the same number of numerical training evaluations. */
export function compareSubspaceMatchedOrderAngleGrid(input: SubspaceMatchedOrderAngleGridRequest) {
  const r = structuredClone(input),
    needed = new Set(r.requiredGroups),
    scope =
      'matched-complete-finite-angle-menu-per-order-numerical-training-comparison-not-global-parameter-optimum' as const;
  if (
    r.baselineLayerGroups.length !== r.layers ||
    r.candidates.length < 1 ||
    r.candidates.length > 256 ||
    r.candidates.length > r.maxEvaluationsPerOrder
  )
    throw new RangeError('Invalid matched finite angle menu population');
  for (const layer of r.baselineLayerGroups) {
    const seen = new Set(layer);
    if (
      layer.length !== needed.size ||
      seen.size !== needed.size ||
      [...needed].some((g) => !seen.has(g))
    )
      throw new RangeError('Unmatched baseline group population');
  }
  const menus = r.candidates.map((c) => {
    if (c.angles.length !== r.layers)
      throw new RangeError('Unmatched finite angle menu layer count');
    return {
      id: c.id,
      angles: c.angles.map((a) => {
        const betas = new Map(a.groupBetas.map((b) => [b.group, b.beta]));
        if (
          a.groupBetas.length !== needed.size ||
          betas.size !== needed.size ||
          [...needed].some((g) => !betas.has(g))
        )
          throw new RangeError('Unmatched angle group population');
        return { gamma: a.gamma, betas };
      }),
    };
  });
  const order = optimizeSubspaceFiniteDepthOrder({
    ...r,
    buildOptions: { ...r.buildOptions, objectivePrecision: 'exact-centered' },
    initialBasisIndices: [r.initialBasisIndex],
  });
  if (order.certificate === null)
    return { status: 'structural-order-withheld' as const, scope, evidence: null };
  function train(layerGroups: ReadonlyArray<readonly number[]>) {
    return selectSubspaceBasisSeededAngleGrid({
      ...r,
      layerGroups,
      maxEvaluations: r.maxEvaluationsPerOrder,
      candidates: menus.map((c) => ({
        id: c.id,
        gamma: c.angles.map((a) => a.gamma),
        beta: layerGroups.map((g, i) => g.map((x) => c.angles[i]!.betas.get(x)!)),
      })),
    });
  }
  const baseline = train(r.baselineLayerGroups),
    selected = train(order.certificate.selectedLayerGroups);
  if (baseline.certificate === null || selected.certificate === null)
    return { status: 'matched-angle-training-withheld' as const, scope, evidence: null };
  if (
    baseline.certificate.evaluations !== selected.certificate.evaluations ||
    baseline.certificate.evaluations !== r.candidates.length ||
    baseline.certificate.selected.simulation.modelDigest !==
      selected.certificate.selected.simulation.modelDigest ||
    selected.certificate.selected.simulation.modelDigest !== order.certificate.modelDigest
  )
    throw new Error('Matched angle grid model or evaluation population mismatch');
  return {
    status: 'matched-finite-angle-menu-trained' as const,
    scope,
    evidence: {
      modelDigest: order.certificate.modelDigest,
      selectedLayerGroups: order.certificate.selectedLayerGroups,
      baseline: baseline.certificate,
      selected: selected.certificate,
      normalizedEnergyExpectationDifference:
        selected.certificate.selected.simulation.normalizedEnergyExpectation -
        baseline.certificate.selected.simulation.normalizedEnergyExpectation,
      globalOptimalMassDifference:
        selected.certificate.selected.simulation.globalOptimalMass -
        baseline.certificate.selected.simulation.globalOptimalMass,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
