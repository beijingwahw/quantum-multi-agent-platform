import { buildSubspaceModel } from '../core/subspace-optimizer.js';
import { validateFiberGroup } from '../core/subspace-kernel-context.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import {
  certifySubspaceFiniteDepthAccessibility,
  type SubspaceFiniteDepthAccessibilityRequest,
} from './subspace-finite-depth-accessibility.js';
export interface SubspaceFiniteDepthOrderSearchRequest extends Omit<
  SubspaceFiniteDepthAccessibilityRequest,
  'layerGroups'
> {
  readonly requiredGroups: readonly number[];
  readonly layers: number;
  readonly maxStates: number;
  readonly maxTransitions: number;
}
/** Exact bounded search of every within-layer permutation of the same
 * required fiber groups. Merge identical structural support/used-group
 * states, never amplitudes or QAOA parameters. */
export function optimizeSubspaceFiniteDepthOrder(input: SubspaceFiniteDepthOrderSearchRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.dimensionCap, 1, 1024) ||
    !safe(r.layers, 1, 4) ||
    !safe(r.requiredGroups.length, 1, 8) ||
    new Set(r.requiredGroups).size !== r.requiredGroups.length ||
    !safe(r.maxStates, 1, 200000) ||
    !safe(r.maxTransitions, 1, 1000000) ||
    !safe(r.maxWork, 1, 20000000) ||
    r.initialBasisIndices.length < 1 ||
    r.initialBasisIndices.length > r.dimensionCap ||
    r.problem.taskIds.length > 64 ||
    r.problem.agentIds.length > 64
  )
    throw new RangeError('Invalid bounded finite-depth fiber order search');
  const scope =
    'exact-finite-declared-fiber-order-structural-objective-outer-bound-not-quantum-optimization' as const;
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
  if (r.requiredGroups.some((g) => !safe(g, 0, model.mixers.length - 1)))
    throw new RangeError('Unknown finite-depth required group');
  for (const g of model.mixers)
    validateFiberGroup(dim, g, 0, model.mixerHamiltonian === 'laplacian');
  let work = dim * (model.mixers.length * 2 + 2),
    states = 1,
    transitions = 0;
  if (work > r.maxWork)
    return { status: 'order-work-budget-exhausted' as const, scope, certificate: null };
  const bits = Array.from({ length: dim }, (_, i) => 1n << BigInt(i));
  let start = 0n;
  for (const i of r.initialBasisIndices) {
    if (!safe(i, 0, dim - 1) || (start & bits[i]!) !== 0n)
      throw new RangeError('Invalid or duplicate initial basis index');
    start |= bits[i]!;
  }
  const masks = r.requiredGroups.map((index) => {
    const g = model.mixers[index]!,
      runs = [];
    for (let i = 0; i < g.runs.length; i += 2) {
      let mask = 0n;
      for (let j = g.runs[i]!; j < g.runs[i + 1]!; j++) mask |= bits[g.order[j]!]!;
      runs.push(mask);
    }
    return runs;
  });
  type Path = { support: bigint; used: number; order: number[]; previous: number[][] };
  let frontier = new Map<bigint, number[][]>([[start, []]]);
  const full = (1 << r.requiredGroups.length) - 1;
  for (let layer = 0; layer < r.layers; layer++) {
    let active = new Map<string, Path>(
      [...frontier].map(([support, previous]) => [
        '0:' + support.toString(16),
        { support, used: 0, order: [], previous },
      ]),
    );
    for (const [step] of r.requiredGroups.entries()) {
      const next = new Map<string, Path>();
      for (const state of active.values()) {
        if (state.order.length !== step) throw new Error('Finite fiber order step invariant');
        for (const [g, runs] of masks.entries()) {
          if ((state.used & (1 << g)) !== 0) continue;
          if (transitions === r.maxTransitions)
            return { status: 'transition-budget-exhausted' as const, scope, certificate: null };
          transitions++;
          if (work + runs.length + 1 > r.maxWork)
            return { status: 'order-work-budget-exhausted' as const, scope, certificate: null };
          work += runs.length + 1;
          let support = state.support;
          for (const run of runs) if ((state.support & run) !== 0n) support |= run;
          const used = state.used | (1 << g),
            key = used + ':' + support.toString(16);
          if (next.has(key)) continue;
          if (states === r.maxStates)
            return { status: 'state-budget-exhausted' as const, scope, certificate: null };
          states++;
          next.set(key, {
            support,
            used,
            order: [...state.order, r.requiredGroups[g]!],
            previous: state.previous,
          });
        }
      }
      active = next;
    }
    frontier = new Map();
    for (const v of active.values()) {
      if (v.used !== full) throw new Error('Incomplete ordered fiber layer census');
      frontier.set(v.support, [...v.previous, v.order]);
    }
  }
  const units =
    model.exactCenteredCost?.energyUnits ?? Array.from(model.energies, exactBinary64Units);
  let chosen: { support: bigint; path: number[][]; minimum: bigint; count: number } | undefined;
  for (const [support, path] of frontier) {
    if (work + dim > r.maxWork)
      return { status: 'order-work-budget-exhausted' as const, scope, certificate: null };
    work += dim;
    let minimum: bigint | undefined,
      count = 0;
    for (let i = 0; i < dim; i++)
      if ((support & bits[i]!) !== 0n) {
        count++;
        const e = units[i]!;
        if (minimum === undefined || e < minimum) minimum = e;
      }
    if (minimum === undefined) throw new Error('Empty finite-order support');
    if (!chosen || minimum < chosen.minimum || (minimum === chosen.minimum && count > chosen.count))
      chosen = { support, path, minimum, count };
  }
  if (!chosen) throw new Error('Completed finite fiber order frontier empty');
  const replay = certifySubspaceFiniteDepthAccessibility({ ...r, layerGroups: chosen.path });
  if (replay.certificate === null)
    return { status: 'selected-order-replay-withheld' as const, scope, certificate: null };
  if (
    replay.certificate.modelDigest !== subspaceModelDigest(model) ||
    replay.certificate.final.bestEnergyUnits !== chosen.minimum.toString() ||
    replay.certificate.reachableBasisIndices.reduce((mask, i) => mask | bits[i]!, 0n) !==
      chosen.support
  )
    throw new Error('Finite fiber order witness support replay mismatch');
  return {
    status: 'certified-optimal-structural-order' as const,
    scope,
    certificate: {
      modelDigest: replay.certificate.modelDigest,
      selectedLayerGroups: chosen.path,
      final: replay.certificate.final,
      reachableBasisIndices: replay.certificate.reachableBasisIndices,
      completedSupportStates: frontier.size,
      states,
      transitions,
      work,
      quantumOptimizationOrControllabilityCertified: false as const,
    },
  };
}
