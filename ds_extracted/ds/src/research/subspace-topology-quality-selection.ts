import { buildSubspaceModel, type SubspaceBuildOptions } from '../core/subspace-optimizer.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import {
  optimizeSubspaceKernelBudgetedSequence,
  type SubspaceKernelBudgetedSequenceRequest,
} from './subspace-kernel-budgeted-sequence.js';
import { certifySubspaceFiniteDepthAccessibility } from './subspace-finite-depth-accessibility.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface SubspaceTopologyQualitySelectionRequest extends Omit<
  SubspaceKernelBudgetedSequenceRequest,
  'buildOptions' | 'initialBasisIndices' | 'allowedGroups'
> {
  readonly initialAssignment: readonly number[];
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly buildOptions: Pick<SubspaceBuildOptions, 'mixerHamiltonian' | 'mixerTopology'>;
    readonly allowedGroups?: readonly number[];
  }>;
  readonly minimumNormalizedReachableQuality: {
    readonly numerator: string;
    readonly denominator: string;
  };
}
/** Compare declared actual canonical mixer topologies on the identical
 * assignment problem and actual initial assignment, never assumed shared
 * basis index. Charge their actual compact runs and prove first target cost. */
export function selectSubspaceTopologyQuality(input: SubspaceTopologyQualitySelectionRequest) {
  const r = structuredClone(input);
  if (
    r.candidates.length < 1 ||
    r.candidates.length > 16 ||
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
    r.problem.agentIds.length > 64
  )
    throw new RangeError('Invalid bounded canonical topology target selection');
  const target = parseExactProbabilityFraction(
      r.minimumNormalizedReachableQuality.numerator,
      r.minimumNormalizedReachableQuality.denominator,
      256,
    ),
    ids = new Set<string>(),
    scope =
      'finite-canonical-topology-structural-quality-budget-comparison-not-realized-quantum-optimization' as const;
  type Row = {
    id: string;
    modelDigest: string;
    initialBasisIndex: number;
    declaredCost: number;
    groupSequence: number[];
    structural: NonNullable<
      ReturnType<typeof certifySubspaceFiniteDepthAccessibility>['certificate']
    >;
  };
  const evaluated: Array<
      Row | { id: string; reason: 'target-not-accessible-within-declared-budget' }
    > = [],
    admitted: Row[] = [];
  let referenceMin: string | undefined,
    referenceMax: string | undefined,
    referenceDimension: number | undefined;
  let referenceAssignments: Int32Array | undefined, referenceUnits: readonly bigint[] | undefined;
  for (const c of r.candidates) {
    if (typeof c.id !== 'string' || !c.id.trim() || c.id.length > 256 || ids.has(c.id))
      throw new RangeError('Invalid or duplicate topology candidate');
    ids.add(c.id);
    const options = { ...c.buildOptions, objectivePrecision: 'exact-centered' as const };
    const model = buildSubspaceModel(r.problem, {
      ...options,
      dimensionCap: r.dimensionCap,
      maxExactCostWork: r.maxWork,
      maxRectangularSwapWork: r.maxWork,
    });
    if (model?.exactCenteredCost === undefined)
      return { status: 'canonical-topology-withheld' as const, scope, certificate: null };
    const min = model.exactCenteredCost.minimumEnergyUnits.toString(),
      max = model.exactCenteredCost.maximumEnergyUnits.toString();
    if (referenceDimension === undefined) {
      referenceDimension = model.dimension;
      referenceMin = min;
      referenceMax = max;
      referenceAssignments = model.assignmentAt.slice();
      referenceUnits = [...model.exactCenteredCost.energyUnits];
    } else if (
      model.dimension !== referenceDimension ||
      min !== referenceMin ||
      max !== referenceMax ||
      model.assignmentAt.some((v, i) => v !== referenceAssignments![i]) ||
      model.exactCenteredCost.energyUnits.some((v, i) => v !== referenceUnits![i])
    )
      throw new Error('Canonical topology changes declared objective population');
    let initial = -1;
    for (let i = 0; i < model.dimension; i++)
      if (r.initialAssignment.every((x, j) => model.assignmentAt[i * model.m + j] === x)) {
        initial = i;
        break;
      }
    if (initial < 0)
      throw new RangeError('Initial assignment is not feasible in canonical topology');
    const allowed = c.allowedGroups ?? model.mixers.map((_, g) => g);
    const search = optimizeSubspaceKernelBudgetedSequence({
      ...r,
      buildOptions: options,
      initialBasisIndices: [initial],
      allowedGroups: allowed,
    });
    if (search.certificate === null)
      return { status: 'topology-frontier-withheld' as const, scope, certificate: null };
    const modelDigest = subspaceModelDigest(model);
    if (search.certificate.sequence.modelDigest !== modelDigest)
      throw new Error('Canonical topology cost model mismatch');
    const span = BigInt(max) - BigInt(min);
    const point = search.certificate.sequence.costQualityFrontier.find(
      (v) => (BigInt(max) - BigInt(v.bestEnergyUnits)) * target.q >= target.p * span,
    );
    if (point === undefined) {
      evaluated.push({ id: c.id, reason: 'target-not-accessible-within-declared-budget' });
      continue;
    }
    const replay = certifySubspaceFiniteDepthAccessibility({
      ...r,
      buildOptions: options,
      initialBasisIndices: [initial],
      layerGroups: [point.groupSequence],
    });
    if (replay.certificate === null)
      return { status: 'topology-target-witness-withheld' as const, scope, certificate: null };
    if (
      replay.certificate.modelDigest !== modelDigest ||
      replay.certificate.final.bestEnergyUnits !== point.bestEnergyUnits
    )
      throw new Error('Canonical topology target witness mismatch');
    const row = {
      id: c.id,
      modelDigest,
      initialBasisIndex: initial,
      declaredCost: point.declaredCost,
      groupSequence: point.groupSequence,
      structural: replay.certificate,
    };
    evaluated.push(row);
    admitted.push(row);
  }
  admitted.sort(
    (a, b) =>
      a.declaredCost - b.declaredCost ||
      a.groupSequence.length - b.groupSequence.length ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return {
    status:
      admitted.length === 0
        ? ('no-declared-topology-achieves-target' as const)
        : ('certified-finite-topology-selection' as const),
    scope,
    certificate: {
      initialAssignment: r.initialAssignment,
      evaluated,
      selected: admitted[0] ?? null,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
