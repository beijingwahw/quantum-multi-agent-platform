import { buildSubspaceModel } from '../core/subspace-optimizer.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import { exactQpuWelfareModel } from '../core/qpu/exact-assignment-welfare.js';
import { isValidAssignment } from '../core/quantum-optimizer.js';
import {
  certifySubspaceFiniteDepthAccessibility,
  type SubspaceFiniteDepthAccessibilityRequest,
} from './subspace-finite-depth-accessibility.js';
export interface SubspaceStructuralWelfareCrosscheckRequest extends SubspaceFiniteDepthAccessibilityRequest {
  readonly maxIndependentNodes: number;
  readonly maxIndependentWork: number;
  readonly maxScoreReplayWork: number;
}
/** Independently replay original assignment welfare for every canonical
 * feasible basis row and the reached witnesses, plus an independent bounded
 * global injective assignment enumeration. No rounded displayed optimum. */
export function crosscheckSubspaceStructuralWelfare(
  input: SubspaceStructuralWelfareCrosscheckRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.maxIndependentNodes, 1, 1000000) ||
    !safe(r.maxIndependentWork, 1, 20000000) ||
    !safe(r.maxScoreReplayWork, 1, 20000000)
  )
    throw new RangeError('Invalid independent structural welfare proof budget');
  const scope =
    'independent-original-exact-assignment-welfare-replay-of-canonical-structural-support' as const;
  const options = { ...r.buildOptions, objectivePrecision: 'exact-centered' as const };
  const structural = certifySubspaceFiniteDepthAccessibility({ ...r, buildOptions: options });
  if (structural.certificate === null)
    return { status: 'structural-proof-withheld' as const, scope, certificate: null };
  const model = buildSubspaceModel(r.problem, {
    ...options,
    dimensionCap: r.dimensionCap,
    maxExactCostWork: r.maxWork,
    maxRectangularSwapWork: r.maxWork,
  });
  if (
    model?.exactCenteredCost === undefined ||
    subspaceModelDigest(model) !== structural.certificate.modelDigest
  )
    throw new Error('Structural welfare model replay identity mismatch');
  const replayWork = model.dimension * (1 + model.m + r.problem.couplings.size);
  if (replayWork > r.maxScoreReplayWork)
    return { status: 'score-replay-budget-exhausted' as const, scope, certificate: null };
  const independent = exactQpuWelfareModel(r.problem);
  const global = independent.boundedOptimum({
    maxNodes: r.maxIndependentNodes,
    maxWork: r.maxIndependentWork,
  });
  if (!global.complete || global.optimumUnits === null)
    return { status: 'global-enumeration-withheld' as const, scope, certificate: null };
  const reachable = new Set(structural.certificate.reachableBasisIndices),
    unique = new Set<string>();
  let reachableBest: bigint | undefined,
    minimum: bigint | undefined,
    bestAssignment: number[] | undefined;
  for (let i = 0; i < model.dimension; i++) {
    const a = Array.from(model.assignmentAt.slice(i * model.m, (i + 1) * model.m)),
      key = a.join(',');
    if (!isValidAssignment(r.problem, a) || unique.has(key))
      throw new Error('Canonical structural basis contains invalid or duplicated assignment');
    unique.add(key);
    const welfare = independent.score(a);
    if (-welfare !== model.exactCenteredCost.energyUnits[i])
      throw new Error('Canonical structural exact welfare score mismatch');
    if (minimum === undefined || welfare < minimum) minimum = welfare;
    if (reachable.has(i) && (reachableBest === undefined || welfare > reachableBest)) {
      reachableBest = welfare;
      bestAssignment = a;
    }
  }
  if (
    reachableBest === undefined ||
    minimum === undefined ||
    bestAssignment === undefined ||
    global.feasibleAssignments !== model.dimension ||
    (-global.optimumUnits).toString() !== structural.certificate.globalMinimumEnergyUnits ||
    (-minimum).toString() !== structural.certificate.globalMaximumEnergyUnits ||
    (-reachableBest).toString() !== structural.certificate.final.bestEnergyUnits
  )
    throw new Error('Independent reachable/global welfare invariant mismatch');
  return {
    status: 'certified-independent-welfare-crosscheck' as const,
    scope,
    certificate: {
      modelDigest: structural.certificate.modelDigest,
      structural: structural.certificate,
      independentlyEnumeratedFeasibleAssignments: global.feasibleAssignments,
      globalOptimumWelfareUnits: global.optimumUnits.toString(),
      reachableBestWelfareUnits: reachableBest.toString(),
      bestReachableAssignment: bestAssignment,
      nodesVisited: global.nodesVisited,
      enumerationWork: global.work,
      scoreReplayWork: replayWork,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
