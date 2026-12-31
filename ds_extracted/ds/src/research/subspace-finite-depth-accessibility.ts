import { createHash } from 'node:crypto';
import { buildSubspaceModel, type SubspaceBuildOptions } from '../core/subspace-optimizer.js';
import type { AssignmentProblem } from '../core/quantum-optimizer.js';
import { validateFiberGroup } from '../core/subspace-kernel-context.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
export interface SubspaceFiniteDepthAccessibilityRequest {
  readonly problem: AssignmentProblem;
  readonly buildOptions: Pick<
    SubspaceBuildOptions,
    'mixerHamiltonian' | 'mixerTopology' | 'objectivePrecision'
  >;
  readonly dimensionCap: number;
  readonly initialBasisIndices: readonly number[];
  /** Explicit ordered fiber mixer groups per layer; diagonal phases cannot expand support. */
  readonly layerGroups: ReadonlyArray<readonly number[]>;
  readonly maxWork: number;
}
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
/** Parameter-independent ideal support outer bound for a canonical actual
 * assignment subspace and explicit finite ordered fiber schedule.
 * Within each disjoint clique run any reached input can reach any member;
 * no claim that every reachable amplitude is nonzero for chosen angles. */
export function certifySubspaceFiniteDepthAccessibility(
  input: SubspaceFiniteDepthAccessibilityRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.dimensionCap, 1, 100000) ||
    !safe(r.maxWork, 1, 20000000) ||
    r.problem.taskIds.length > 64 ||
    r.problem.agentIds.length > 64 ||
    !safe(r.layerGroups.length, 0, 512) ||
    r.layerGroups.reduce((s, x) => s + x.length, 0) > 4096 ||
    r.initialBasisIndices.length < 1 ||
    r.initialBasisIndices.length > r.dimensionCap
  )
    throw new RangeError('Invalid bounded finite-depth assignment accessibility');
  const scope =
    'canonical-assignment-subspace-ordered-finite-fiber-support-outer-bound-not-controllability' as const;
  const model = buildSubspaceModel(r.problem, {
    ...r.buildOptions,
    dimensionCap: r.dimensionCap,
    objectivePrecision: r.buildOptions.objectivePrecision ?? 'exact-centered',
    maxExactCostWork: r.maxWork,
    maxRectangularSwapWork: r.maxWork,
  });
  if (model === null)
    return { status: 'canonical-model-withheld' as const, scope, certificate: null };
  const dim = model.dimension;
  const groups = r.layerGroups.flat();
  if (groups.some((g) => !safe(g, 0, model.mixers.length - 1)))
    throw new RangeError('Unknown finite-depth fiber group');
  const requiredWork =
    dim * (2 + 2 * model.mixers.length + 2 * groups.length + r.layerGroups.length);
  if (requiredWork > r.maxWork)
    return { status: 'support-work-budget-exhausted' as const, scope, certificate: null };
  for (const g of model.mixers)
    validateFiberGroup(dim, g, 0, model.mixerHamiltonian === 'laplacian');
  const support = new Uint8Array(dim),
    initialSet = new Set<number>();
  for (const i of r.initialBasisIndices) {
    if (!safe(i, 0, dim - 1) || initialSet.has(i))
      throw new RangeError('Invalid or duplicate initial basis index');
    initialSet.add(i);
    support[i] = 1;
  }
  const units =
    model.exactCenteredCost?.energyUnits ?? Array.from(model.energies, exactBinary64Units);
  let globalMin = units[0]!,
    globalMax = units[0]!;
  for (const e of units) {
    if (e < globalMin) globalMin = e;
    if (e > globalMax) globalMax = e;
  }
  function snapshot() {
    let count = 0,
      min: bigint | undefined,
      bestIndex = -1;
    for (let i = 0; i < dim; i++)
      if (support[i]) {
        count++;
        const e = units[i]!;
        if (min === undefined || e < min) {
          min = e;
          bestIndex = i;
        }
      }
    if (min === undefined) throw new Error('Finite-depth structural support unexpectedly empty');
    const n = globalMax - min,
      d = globalMax - globalMin,
      g = d === 0n ? 1n : gcd(n, d);
    return {
      reachableBasisCount: count,
      bestEnergyUnits: min.toString(),
      bestBasisIndex: bestIndex,
      normalizedReachableQuality:
        d === 0n ? null : { numerator: (n / g).toString(), denominator: (d / g).toString() },
    };
  }
  const trace = [snapshot()];
  for (const layer of r.layerGroups) {
    for (const index of layer) {
      const g = model.mixers[index]!;
      // Runs are disjoint under validated compact fiber partition, so
      // in-place boolean expansion is exactly one mixer group, not closure.
      for (let j = 0; j < g.runs.length; j += 2) {
        const start = g.runs[j]!,
          end = g.runs[j + 1]!;
        let active = false;
        for (let i = start; i < end; i++)
          if (support[g.order[i]!]) {
            active = true;
            break;
          }
        if (active) for (let i = start; i < end; i++) support[g.order[i]!] = 1;
      }
    }
    trace.push(snapshot());
  }
  const final = trace.at(-1)!;
  const modelDigest = subspaceModelDigest(model),
    reachableBasisIndices = Array.from({ length: dim }, (_, i) => i).filter((i) => support[i]);
  return {
    status: 'certified-support-outer-bound' as const,
    scope,
    certificate: {
      modelDigest,
      diagnosticDigest: createHash('sha256')
        .update(JSON.stringify([modelDigest, r.initialBasisIndices, r.layerGroups]))
        .digest('hex'),
      dimension: dim,
      globalMinimumEnergyUnits: globalMin.toString(),
      globalMaximumEnergyUnits: globalMax.toString(),
      trace,
      final,
      reachableBasisIndices,
      globalOptimumStructurallyAccessible: final.bestEnergyUnits === globalMin.toString(),
      requiredWork,
      quantumOptimizationOrControllabilityCertified: false as const,
    },
  };
}
