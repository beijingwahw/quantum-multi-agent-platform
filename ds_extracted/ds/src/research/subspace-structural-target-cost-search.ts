import { buildSubspaceModel } from '../core/subspace-optimizer.js';
import { subspaceModelDigest } from '../core/subspace-model-provenance.js';
import { validateFiberGroup } from '../core/subspace-kernel-context.js';
import { exactBinary64Units } from '../utils/exact-binary64.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import { certifySubspaceFiniteDepthAccessibility } from './subspace-finite-depth-accessibility.js';
import type { SubspaceMinimumStructuralQualityCostRequest } from './subspace-minimum-structural-quality-cost.js';
/** Target-directed Dijkstra over bounded structural support and application
 * depth. Every group costs a positive declared amount, so the first
 * satisfying popped state is the minimum cost without exhausting higher
 * budget layers. This is a structural objective target, not an amplitude. */
export function searchSubspaceStructuralTargetCost(
  input: SubspaceMinimumStructuralQualityCostRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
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
    throw new RangeError('Invalid bounded target-directed structural cost search');
  const target = parseExactProbabilityFraction(
    r.minimumNormalizedReachableQuality.numerator,
    r.minimumNormalizedReachableQuality.denominator,
    256,
  );
  const scope =
    'minimum-declared-cost-structural-target-directed-positive-edge-search-not-realized-optimization' as const;
  const model = buildSubspaceModel(r.problem, {
    ...r.buildOptions,
    dimensionCap: r.dimensionCap,
    objectivePrecision: r.buildOptions.objectivePrecision ?? 'exact-centered',
    maxExactCostWork: r.maxWork,
    maxRectangularSwapWork: r.maxWork,
  });
  if (model === null)
    return { status: 'canonical-model-withheld' as const, scope, certificate: null };
  const dim = model.dimension,
    seen = new Set<number>();
  for (const g of r.groupCosts) {
    if (
      !safe(g.group, 0, model.mixers.length - 1) ||
      seen.has(g.group) ||
      !safe(g.declaredCost, 1, 1000000000)
    )
      throw new RangeError('Invalid or duplicate target-directed group cost');
    seen.add(g.group);
  }
  for (const g of model.mixers)
    validateFiberGroup(dim, g, 0, model.mixerHamiltonian === 'laplacian');
  let work = dim * (2 + 2 * model.mixers.length),
    states = 1,
    transitions = 0,
    popped = 0;
  class Exhausted extends Error {}
  const charge = (n = 1) => {
    if (work + n > r.maxWork) throw new Exhausted();
    work += n;
  };
  if (work > r.maxWork)
    return { status: 'target-search-work-exhausted' as const, scope, certificate: null };
  const masks = Array.from({ length: dim }, (_, i) => 1n << BigInt(i));
  let start = 0n;
  for (const i of r.initialBasisIndices) {
    if (!safe(i, 0, dim - 1) || (start & masks[i]!) !== 0n)
      throw new RangeError('Invalid or duplicate initial target basis');
    start |= masks[i]!;
  }
  const options = r.groupCosts.map((o) => {
    const g = model.mixers[o.group]!,
      runs = [];
    for (let i = 0; i < g.runs.length; i += 2) {
      let m = 0n;
      for (let j = g.runs[i]!; j < g.runs[i + 1]!; j++) m |= masks[g.order[j]!]!;
      runs.push(m);
    }
    return { ...o, runs };
  });
  const units =
    model.exactCenteredCost?.energyUnits ?? Array.from(model.energies, exactBinary64Units);
  let min = units[0]!,
    max = units[0]!;
  for (const u of units) {
    if (u < min) min = u;
    if (u > max) max = u;
  }
  const span = max - min;
  type State = { support: bigint; cost: number; path: number[]; key: string };
  const stateKey = (support: bigint, depth: number) => depth + ':' + support.toString(16);
  const heap: State[] = [];
  const less = (a: State, b: State) => {
    charge();
    return a.cost < b.cost || (a.cost === b.cost && a.path.length < b.path.length);
  };
  function push(s: State) {
    heap.push(s);
    let i = heap.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (!less(heap[i]!, heap[j]!)) break;
      [heap[i], heap[j]] = [heap[j]!, heap[i]!];
      i = j;
    }
  }
  function pop() {
    const x = heap[0]!,
      last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        let j = i * 2 + 1;
        if (j >= heap.length) break;
        if (j + 1 < heap.length && less(heap[j + 1]!, heap[j]!)) j++;
        if (!less(heap[j]!, heap[i]!)) break;
        [heap[i], heap[j]] = [heap[j]!, heap[i]!];
        i = j;
      }
    }
    return x;
  }
  const initial = { support: start, cost: 0, path: [], key: stateKey(start, 0) },
    distances = new Map<string, number>([[initial.key, 0]]);
  try {
    push(initial);
    while (heap.length > 0) {
      const s = pop();
      charge();
      if (distances.get(s.key) !== s.cost) continue;
      popped++;
      charge(dim);
      let best: bigint | undefined;
      for (let i = 0; i < dim; i++)
        if ((s.support & masks[i]!) !== 0n && (best === undefined || units[i]! < best))
          best = units[i]!;
      if (best === undefined) throw new Error('Empty target-directed finite support');
      if ((max - best) * target.q >= target.p * span) {
        const replay = certifySubspaceFiniteDepthAccessibility({ ...r, layerGroups: [s.path] });
        if (replay.certificate === null)
          return { status: 'target-witness-replay-withheld' as const, scope, certificate: null };
        if (
          replay.certificate.modelDigest !== subspaceModelDigest(model) ||
          replay.certificate.final.bestEnergyUnits !== best.toString()
        )
          throw new Error('Target-directed support witness mismatch');
        return {
          status: 'certified-minimum-target-cost' as const,
          scope,
          certificate: {
            declaredCost: s.cost,
            groupSequence: s.path,
            structural: replay.certificate,
            states,
            popped,
            transitions,
            work,
            quantumOptimizationOrControllabilityCertified: false as const,
          },
        };
      }
      if (s.path.length === r.maximumGroupApplications) continue;
      for (const g of options) {
        if (transitions === r.maxTransitions)
          return { status: 'transition-budget-exhausted' as const, scope, certificate: null };
        transitions++;
        const cost = s.cost + g.declaredCost;
        if (cost > r.maximumDeclaredCost) continue;
        charge(g.runs.length + 1);
        let support = s.support;
        for (const mask of g.runs) if ((s.support & mask) !== 0n) support |= mask;
        const key = stateKey(support, s.path.length + 1),
          old = distances.get(key);
        if (old !== undefined && old <= cost) continue;
        if (old === undefined) {
          if (states === r.maxStates)
            return { status: 'state-budget-exhausted' as const, scope, certificate: null };
          states++;
        }
        distances.set(key, cost);
        push({ support, cost, path: [...s.path, g.group], key });
      }
    }
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'target-search-work-exhausted' as const, scope, certificate: null };
    throw e;
  }
  return { status: 'no-target-within-declared-bounds' as const, scope, certificate: null };
}
