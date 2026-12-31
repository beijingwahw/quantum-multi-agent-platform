import { buildSubspaceModel, type SubspaceBuildOptions } from '../core/subspace-optimizer.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import {
  optimizeSubspaceKernelBudgetedSequence,
  type SubspaceKernelBudgetedSequenceRequest,
} from './subspace-kernel-budgeted-sequence.js';
import { simulateSubspaceBasisSeededOrder } from './subspace-basis-seeded-order-simulation.js';
export interface SubspaceTopologyBudgetAblationRequest extends Omit<
  SubspaceKernelBudgetedSequenceRequest,
  'buildOptions' | 'initialBasisIndices' | 'allowedGroups'
> {
  readonly initialAssignment: readonly number[];
  readonly baseline: Pick<SubspaceBuildOptions, 'mixerHamiltonian' | 'mixerTopology'>;
  readonly comparison: Pick<SubspaceBuildOptions, 'mixerHamiltonian' | 'mixerTopology'>;
  readonly gamma: number;
  readonly beta: number;
}
/** Matched common declared kernel budget and actual initial assignment, with
 * each topology selecting its own structural sequence before identical
 * fixed-angle ideal simulation. No hardware cost equivalence is inferred. */
export function compareSubspaceTopologyBudgetAblation(
  input: SubspaceTopologyBudgetAblationRequest,
) {
  const r = structuredClone(input);
  if (
    r.initialAssignment.length !== r.problem.taskIds.length ||
    r.initialAssignment.some(
      (a) => !Number.isInteger(a) || a < 0 || a >= r.problem.agentIds.length,
    ) ||
    !Number.isSafeInteger(r.dimensionCap) ||
    r.dimensionCap < 1 ||
    r.dimensionCap > 1024 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 20000000 ||
    r.problem.taskIds.length > 64 ||
    r.problem.agentIds.length > 64 ||
    !Number.isFinite(r.gamma) ||
    Math.abs(r.gamma) > 2 * Math.PI ||
    !Number.isFinite(r.beta) ||
    Math.abs(r.beta) > 2 * Math.PI
  )
    throw new RangeError('Invalid bounded matched topology budget ablation');
  const scope =
    'matched-declared-compact-kernel-budget-actual-ideal-topology-ablation-not-hardware-cost-or-advantage' as const;
  let reference: { assignments: Int32Array; units: readonly bigint[] } | undefined;
  function evaluate(option: Pick<SubspaceBuildOptions, 'mixerHamiltonian' | 'mixerTopology'>) {
    const options = { ...option, objectivePrecision: 'exact-centered' as const };
    const model = buildSubspaceModel(r.problem, {
      ...options,
      dimensionCap: r.dimensionCap,
      maxExactCostWork: r.maxWork,
      maxRectangularSwapWork: r.maxWork,
    });
    if (model?.exactCenteredCost === undefined) return null;
    const units = model.exactCenteredCost.energyUnits;
    if (reference === undefined)
      reference = { assignments: model.assignmentAt.slice(), units: [...units] };
    else if (
      reference.assignments.length !== model.assignmentAt.length ||
      reference.units.length !== units.length ||
      model.assignmentAt.some((x, i) => x !== reference!.assignments[i]) ||
      units.some((x, i) => x !== reference!.units[i])
    )
      throw new Error('Compared topology changes canonical objective population');
    let initial = -1;
    for (let i = 0; i < model.dimension; i++)
      if (r.initialAssignment.every((a, j) => model.assignmentAt[i * model.m + j] === a)) {
        initial = i;
        break;
      }
    if (initial < 0) throw new RangeError('Initial assignment not feasible for matched topology');
    const search = optimizeSubspaceKernelBudgetedSequence({
      ...r,
      buildOptions: options,
      initialBasisIndices: [initial],
      allowedGroups: model.mixers.map((_, i) => i),
    });
    if (search.certificate === null) return null;
    const sequence = search.certificate.sequence.selectedGroupSequence;
    // One cost phase, then the selected declared sequence. Repeated cost
    // phases are not inserted merely to increase the depth of either variant.
    const sim = simulateSubspaceBasisSeededOrder({
      ...r,
      buildOptions: options,
      initialBasisIndex: initial,
      layers: [{ gamma: r.gamma, mixers: sequence.map((group) => ({ group, beta: r.beta })) }],
    });
    if (sim.evidence === null) return null;
    if (
      sim.evidence.modelDigest !== subspaceModelDigest(model) ||
      search.certificate.sequence.modelDigest !== sim.evidence.modelDigest
    )
      throw new Error('Matched topology canonical evidence mismatch');
    return { options, search: search.certificate, simulation: sim.evidence };
  }
  const baseline = evaluate(r.baseline),
    comparison = evaluate(r.comparison);
  if (baseline === null || comparison === null)
    return { status: 'topology-proof-or-simulation-withheld' as const, scope, evidence: null };
  return {
    status: 'simulated-matched-budget-comparison' as const,
    scope,
    evidence: {
      baseline,
      comparison,
      globalOptimalMassDifference:
        comparison.simulation.globalOptimalMass - baseline.simulation.globalOptimalMass,
      normalizedEnergyExpectationDifference:
        comparison.simulation.normalizedEnergyExpectation -
        baseline.simulation.normalizedEnergyExpectation,
      realizedImprovementGuaranteed: false as const,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
