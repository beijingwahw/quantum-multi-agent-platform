import { buildSubspaceModel, SubspaceState } from '../core/subspace-optimizer.js';
import { applyValidatedCostPhase, assertUnitStateProbabilityMass } from '../core/solver-common.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import {
  certifySubspaceFiniteDepthAccessibility,
  type SubspaceFiniteDepthAccessibilityRequest,
} from './subspace-finite-depth-accessibility.js';
export interface SubspaceBasisSeededOrderSimulationRequest extends Omit<
  SubspaceFiniteDepthAccessibilityRequest,
  'initialBasisIndices' | 'layerGroups'
> {
  readonly initialBasisIndex: number;
  readonly layers: ReadonlyArray<{
    readonly gamma: number;
    readonly mixers: ReadonlyArray<{ readonly group: number; readonly beta: number }>;
  }>;
}
/** Actual ideal basis-seeded exact-centered assignment fiber circuit, with an
 * independent structural support envelope and exact-energy optimum mass.
 * This is not the production uniform-initial-state QAOA optimizer. */
export function simulateSubspaceBasisSeededOrder(input: SubspaceBasisSeededOrderSimulationRequest) {
  const r = structuredClone(input);
  if (
    r.layers.length > 512 ||
    r.layers.reduce((s, l) => s + l.mixers.length, 0) > 4096 ||
    r.layers.some(
      (l) =>
        !Number.isFinite(l.gamma) ||
        Math.abs(l.gamma) > 2 * Math.PI ||
        l.mixers.some((m) => !Number.isFinite(m.beta) || Math.abs(m.beta) > 2 * Math.PI),
    )
  )
    throw new RangeError('Invalid bounded basis-seeded fiber angles');
  const scope =
    'actual-ideal-basis-seeded-exact-centered-fiber-circuit-with-structural-support-bound-not-production-optimizer' as const;
  const buildOptions = { ...r.buildOptions, objectivePrecision: 'exact-centered' as const };
  const bound = certifySubspaceFiniteDepthAccessibility({
    ...r,
    buildOptions,
    initialBasisIndices: [r.initialBasisIndex],
    layerGroups: r.layers.map((l) => l.mixers.map((m) => m.group)),
  });
  if (bound.certificate === null)
    return { status: 'support-proof-withheld' as const, scope, evidence: null };
  const model = buildSubspaceModel(r.problem, {
    ...buildOptions,
    dimensionCap: r.dimensionCap,
    maxExactCostWork: r.maxWork,
    maxRectangularSwapWork: r.maxWork,
  });
  if (
    model?.exactCenteredCost === undefined ||
    subspaceModelDigest(model) !== bound.certificate.modelDigest
  )
    throw new Error('Basis-seeded model replay identity mismatch');
  const dim = model.dimension,
    work = dim * (r.layers.reduce((s, l) => s + l.mixers.length + 1, 0) + 2);
  if (work > r.maxWork)
    return { status: 'simulation-work-budget-exhausted' as const, scope, evidence: null };
  const state = new SubspaceState(dim),
    energies = model.exactCenteredCost.normalized;
  state.re.fill(0);
  state.im.fill(0);
  state.re[r.initialBasisIndex] = 1;
  for (const layer of r.layers) {
    applyValidatedCostPhase(state, layer.gamma, energies);
    for (const m of layer.mixers) {
      const g = model.mixers[m.group]!;
      if (model.mixerHamiltonian === 'laplacian') state.applyFiberLaplacian(g, m.beta);
      else state.applyFiberMixer(g, m.beta);
    }
  }
  const reachable = new Set(bound.certificate.reachableBasisIndices),
    probabilities = [];
  const globalOptimalBasisIndices: number[] = [];
  let mass = 0,
    outsideMass = 0,
    globalOptimalMass = 0,
    normalizedEnergyExpectation = 0;
  for (let i = 0; i < dim; i++) {
    const probability = state.re[i]! * state.re[i]! + state.im[i]! * state.im[i]!;
    if (!Number.isFinite(probability) || probability < 0)
      throw new Error('Invalid basis-seeded simulated probability');
    mass += probability;
    normalizedEnergyExpectation += probability * energies[i]!;
    if (!reachable.has(i)) outsideMass += probability;
    if (model.exactCenteredCost.energyUnits[i] === model.exactCenteredCost.minimumEnergyUnits) {
      globalOptimalMass += probability;
      globalOptimalBasisIndices.push(i);
    }
    probabilities.push(probability);
  }
  assertUnitStateProbabilityMass(mass);
  // Off-support amplitudes are untouched zero under disjoint fiber runs and diagonal phases.
  if (outsideMass !== 0)
    throw new Error('Actual ideal fiber simulation escaped structural support');
  return {
    status: 'simulated' as const,
    scope,
    evidence: {
      modelDigest: bound.certificate.modelDigest,
      structuralBound: bound.certificate,
      probabilities,
      probabilityMass: mass,
      outsideStructuralSupportMass: outsideMass,
      globalOptimalMass,
      globalOptimalBasisIndices,
      normalizedEnergyExpectation,
      work,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
