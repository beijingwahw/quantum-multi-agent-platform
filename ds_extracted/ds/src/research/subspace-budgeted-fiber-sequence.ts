import { buildSubspaceModel } from '../core/subspace-optimizer.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import { validateFiberGroup } from '../core/subspace-kernel-context.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import {
  certifySubspaceFiniteDepthAccessibility,
  type SubspaceFiniteDepthAccessibilityRequest,
} from './subspace-finite-depth-accessibility.js';
export interface SubspaceBudgetedFiberSequenceRequest extends Omit<
  SubspaceFiniteDepthAccessibilityRequest,
  'layerGroups'
> {
  readonly groupCosts: ReadonlyArray<{ readonly group: number; readonly declaredCost: number }>;
  readonly maximumGroupApplications: number;
  readonly maximumDeclaredCost: number;
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxDominanceComparisons?: number;
}
/** Complete bounded structural sequence search with optional stopping and
 * repeated mixer groups. Exact best reachable energy comes first, then least
 * declared group cost and larger support. No mixer gate cost is inferred. */
export function optimizeSubspaceBudgetedFiberSequence(input: SubspaceBudgetedFiberSequenceRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const dominanceCap = r.maxDominanceComparisons ?? 0;
  if (
    !safe(dominanceCap, 0, 1000000) ||
    !safe(r.dimensionCap, 1, 1024) ||
    !safe(r.maxWork, 1, 20000000) ||
    !safe(r.maximumGroupApplications, 0, 32) ||
    !safe(r.maximumDeclaredCost, 0, 1000000000) ||
    !safe(r.groupCosts.length, 0, 32) ||
    !safe(r.maxStates, 1, 200000) ||
    !safe(r.maxTransitions, 1, 1000000) ||
    r.initialBasisIndices.length < 1 ||
    r.initialBasisIndices.length > r.dimensionCap ||
    r.problem.taskIds.length > 64 ||
    r.problem.agentIds.length > 64
  )
    throw new RangeError('Invalid bounded structural fiber sequence search');
  const scope =
    'exact-budgeted-declared-fiber-sequence-structural-objective-ceiling-not-hardware-cost' as const;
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
  const seen = new Set<number>();
  for (const g of r.groupCosts) {
    if (
      !safe(g.group, 0, model.mixers.length - 1) ||
      seen.has(g.group) ||
      !safe(g.declaredCost, 1, 1000000000)
    )
      throw new RangeError('Invalid or duplicate declared fiber group cost');
    seen.add(g.group);
  }
  for (const g of model.mixers)
    validateFiberGroup(dim, g, 0, model.mixerHamiltonian === 'laplacian');
  let work = dim * (2 + 2 * model.mixers.length),
    states = 1,
    transitions = 0,
    dominanceComparisons = 0,
    dominancePruned = 0;
  if (work > r.maxWork)
    return { status: 'sequence-work-budget-exhausted' as const, scope, certificate: null };
  const bits = Array.from({ length: dim }, (_, i) => 1n << BigInt(i));
  let first = 0n;
  for (const i of r.initialBasisIndices) {
    if (!safe(i, 0, dim - 1) || (first & bits[i]!) !== 0n)
      throw new RangeError('Invalid or duplicate initial basis index');
    first |= bits[i]!;
  }
  const options = r.groupCosts.map((o) => {
    const g = model.mixers[o.group]!,
      runs = [];
    for (let i = 0; i < g.runs.length; i += 2) {
      let mask = 0n;
      for (let j = g.runs[i]!; j < g.runs[i + 1]!; j++) mask |= bits[g.order[j]!]!;
      runs.push(mask);
    }
    return { ...o, runs };
  });
  type State = { support: bigint; cost: number; path: number[] };
  let frontier = new Map<bigint, State>([[first, { support: first, cost: 0, path: [] }]]);
  const history: Array<{ support: bigint; cost: number; depth: number }> = [
    { support: first, cost: 0, depth: 0 },
  ];
  const units =
    model.exactCenteredCost?.energyUnits ?? Array.from(model.energies, exactBinary64Units);
  let chosen: { state: State; minimum: bigint; count: number } | undefined;
  const costFrontier = new Map<number, { state: State; minimum: bigint; count: number }>();
  // At a fixed number of operations, equal support at lower cost dominates
  // all continuations from that support. Across depths evaluate every stop.
  for (let depth = 0; depth <= r.maximumGroupApplications; depth++) {
    for (const state of frontier.values()) {
      if (work + dim > r.maxWork)
        return { status: 'sequence-work-budget-exhausted' as const, scope, certificate: null };
      work += dim;
      let minimum: bigint | undefined,
        count = 0;
      for (let i = 0; i < dim; i++)
        if ((state.support & bits[i]!) !== 0n) {
          count++;
          const e = units[i]!;
          if (minimum === undefined || e < minimum) minimum = e;
        }
      if (minimum === undefined) throw new Error('Empty budgeted fiber support');
      const atCost = costFrontier.get(state.cost);
      if (
        !atCost ||
        minimum < atCost.minimum ||
        (minimum === atCost.minimum && count > atCost.count)
      )
        costFrontier.set(state.cost, { state, minimum, count });
      if (
        !chosen ||
        minimum < chosen.minimum ||
        (minimum === chosen.minimum &&
          (state.cost < chosen.state.cost ||
            (state.cost === chosen.state.cost && count > chosen.count)))
      )
        chosen = { state, minimum, count };
    }
    if (depth === r.maximumGroupApplications || frontier.size === 0) break;
    const next = new Map<bigint, State>();
    for (const state of frontier.values())
      for (const option of options) {
        if (transitions === r.maxTransitions)
          return { status: 'transition-budget-exhausted' as const, scope, certificate: null };
        transitions++;
        const cost = state.cost + option.declaredCost;
        if (cost > r.maximumDeclaredCost) continue;
        if (work + option.runs.length + 1 > r.maxWork)
          return { status: 'sequence-work-budget-exhausted' as const, scope, certificate: null };
        work += option.runs.length + 1;
        let support = state.support;
        for (const mask of option.runs) if ((state.support & mask) !== 0n) support |= mask;
        let dominated = false;
        // Earlier or equal-depth superset with no larger cost has every
        // continuation available to this path by monotonic fiber support.
        if (dominanceCap > 0)
          for (const previous of history) {
            if (dominanceComparisons === dominanceCap || work === r.maxWork) break;
            dominanceComparisons++;
            work++;
            if (
              previous.depth <= depth + 1 &&
              previous.cost <= cost &&
              (previous.support & support) === support
            ) {
              dominated = true;
              break;
            }
          }
        if (dominated) {
          dominancePruned++;
          continue;
        }
        const old = next.get(support);
        if (old && old.cost <= cost) continue;
        if (!old) {
          if (states === r.maxStates)
            return { status: 'state-budget-exhausted' as const, scope, certificate: null };
          states++;
        }
        next.set(support, { support, cost, path: [...state.path, option.group] });
        if (dominanceCap > 0) history.push({ support, cost, depth: depth + 1 });
      }
    frontier = next;
  }
  if (!chosen) throw new Error('Completed budgeted fiber sequence frontier empty');
  const frontierWork = costFrontier.size * (1 + Math.ceil(Math.log2(costFrontier.size)));
  if (work + frontierWork > r.maxWork)
    return { status: 'sequence-work-budget-exhausted' as const, scope, certificate: null };
  work += frontierWork;
  const costQualityFrontier = [];
  let last: bigint | undefined;
  for (const [declaredCost, row] of [...costFrontier].sort(([a], [b]) => a - b)) {
    if (last !== undefined && row.minimum >= last) continue;
    costQualityFrontier.push({
      declaredCost,
      bestEnergyUnits: row.minimum.toString(),
      reachableBasisCount: row.count,
      groupSequence: row.state.path,
    });
    last = row.minimum;
  }
  const replay = certifySubspaceFiniteDepthAccessibility({
    ...r,
    layerGroups: [chosen.state.path],
  });
  if (replay.certificate === null)
    return { status: 'selected-sequence-replay-withheld' as const, scope, certificate: null };
  if (
    replay.certificate.modelDigest !== subspaceModelDigest(model) ||
    replay.certificate.final.bestEnergyUnits !== chosen.minimum.toString() ||
    replay.certificate.reachableBasisIndices.reduce((m, i) => m | bits[i]!, 0n) !==
      chosen.state.support
  )
    throw new Error('Budgeted fiber sequence replay mismatch');
  return {
    status: 'certified-optimal-structural-sequence' as const,
    scope,
    certificate: {
      modelDigest: replay.certificate.modelDigest,
      selectedGroupSequence: chosen.state.path,
      declaredCost: chosen.state.cost,
      structural: replay.certificate,
      costQualityFrontier,
      states,
      transitions,
      dominanceComparisons,
      dominancePruned,
      work,
      quantumOptimizationOrControllabilityCertified: false as const,
    },
  };
}
