import { buildSubspaceModel } from '../core/subspace-optimizer.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import { validateFiberGroup } from '../core/subspace-kernel-context.js';
import {
  optimizeSubspaceBudgetedFiberSequence,
  type SubspaceBudgetedFiberSequenceRequest,
} from './subspace-budgeted-fiber-sequence.js';
export interface SubspaceKernelBudgetedSequenceRequest extends Omit<
  SubspaceBudgetedFiberSequenceRequest,
  'groupCosts'
> {
  readonly allowedGroups: readonly number[];
  readonly kernelCost: {
    readonly fixedGroup: number;
    readonly perFiber: number;
    readonly perUpdatedState: number;
  };
}
/** Bind a declared compact classical fiber-kernel work model to actual
 * canonical fiber cardinalities, and feed those exact group costs into
 * the structural sequence optimum. No circuit gate costs inferred. */
export type SubspaceKernelCostDerivationRequest = Pick<
  SubspaceKernelBudgetedSequenceRequest,
  'problem' | 'buildOptions' | 'dimensionCap' | 'maxWork' | 'allowedGroups' | 'kernelCost'
>;
export function deriveCanonicalSubspaceKernelCosts(input: SubspaceKernelCostDerivationRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    r.problem.taskIds.length > 64 ||
    r.problem.agentIds.length > 64 ||
    !safe(r.dimensionCap, 1, 1024) ||
    !safe(r.maxWork, 1, 20000000) ||
    r.allowedGroups.length > 32 ||
    new Set(r.allowedGroups).size !== r.allowedGroups.length ||
    !safe(r.kernelCost.fixedGroup, 1, 1000000) ||
    !safe(r.kernelCost.perFiber, 0, 1000000) ||
    !safe(r.kernelCost.perUpdatedState, 0, 1000000)
  )
    throw new RangeError('Invalid bounded compact fiber kernel cost model');
  const scope =
    'actual-canonical-compact-fiber-cardinality-declared-classical-kernel-cost-structural-sequence' as const;
  const model = buildSubspaceModel(r.problem, {
    ...r.buildOptions,
    dimensionCap: r.dimensionCap,
    objectivePrecision: r.buildOptions.objectivePrecision ?? 'exact-centered',
    maxExactCostWork: r.maxWork,
    maxRectangularSwapWork: r.maxWork,
  });
  if (model === null)
    return { status: 'canonical-model-withheld' as const, scope, certificate: null };
  const groups = r.allowedGroups.map((index) => {
    if (!safe(index, 0, model.mixers.length - 1))
      throw new RangeError('Unknown kernel cost fiber group');
    const g = model.mixers[index]!;
    validateFiberGroup(model.dimension, g, 0, model.mixerHamiltonian === 'laplacian');
    let updatedStates = 0;
    for (let j = 0; j < g.runs.length; j += 2) updatedStates += g.runs[j + 1]! - g.runs[j]!;
    const fibers = g.runs.length / 2,
      cost =
        BigInt(r.kernelCost.fixedGroup) +
        BigInt(fibers) * BigInt(r.kernelCost.perFiber) +
        BigInt(updatedStates) * BigInt(r.kernelCost.perUpdatedState);
    if (cost > 1000000000n)
      throw new RangeError('Declared finite group cost exceeds sequence interface');
    return { group: index, label: g.label, fibers, updatedStates, declaredCost: Number(cost) };
  });
  return {
    status: 'derived' as const,
    scope,
    certificate: { modelDigest: subspaceModelDigest(model), groupCosts: groups },
  };
}
export function optimizeSubspaceKernelBudgetedSequence(
  input: SubspaceKernelBudgetedSequenceRequest,
) {
  const r = structuredClone(input),
    derived = deriveCanonicalSubspaceKernelCosts(r);
  const scope = derived.scope;
  if (derived.certificate === null)
    return { status: 'canonical-model-withheld' as const, scope, certificate: null };
  const groups = derived.certificate.groupCosts;
  const result = optimizeSubspaceBudgetedFiberSequence({
    ...r,
    groupCosts: groups.map((g) => ({ group: g.group, declaredCost: g.declaredCost })),
  });
  if (result.certificate === null)
    return { status: 'sequence-proof-withheld' as const, scope, certificate: null };
  if (result.certificate.modelDigest !== derived.certificate.modelDigest)
    throw new Error('Kernel cost canonical model identity mismatch');
  const costByGroup = new Map(groups.map((g) => [g.group, g.declaredCost]));
  const total = result.certificate.selectedGroupSequence.reduce(
    (s, g) => s + costByGroup.get(g)!,
    0,
  );
  if (total !== result.certificate.declaredCost)
    throw new Error('Kernel cost selected sequence reconciliation mismatch');
  return {
    status: 'certified-optimal-declared-kernel-sequence' as const,
    scope,
    certificate: {
      groupCosts: groups,
      sequence: result.certificate,
      quantumHardwareCostClaimAllowed: false as const,
    },
  };
}
