import { boundedComplexRational, type SignedRational } from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import {
  evaluateProjectiveQpeCost,
  type ProjectiveQpeRequest,
  type ProjectiveQpeResources,
} from './projective-qpe-cost-ledger.js';

export interface ProjectiveQpeFilterOptimizationRequest {
  readonly ledger: ProjectiveQpeRequest;
  readonly objective: 'ticks' | 'qubit-ticks';
  readonly selection: 'all-filters' | 'optional-filters';
  readonly minimumQualifiedProbability: {
    readonly numerator: string;
    readonly denominator: string;
  };
  readonly maxWork: number;
  /** Applies to every reached preparation/filter/QPE resource in a qualified route. */
  readonly maximumPeakPhysicalQubits?: number;
}

/** Exact subset DP for declared commuting filters. For any prefix set S,
 * reaching mass and final target mass are independent of its order. The
 * cheapest prefix therefore dominates all other orderings of S. */
export function optimizeProjectiveQpeFilters(r: ProjectiveQpeFilterOptimizationRequest) {
  const { ledger } = r;
  const objective: unknown = r.objective,
    selection: unknown = r.selection;
  if (
    (objective !== 'ticks' && objective !== 'qubit-ticks') ||
    (selection !== 'all-filters' && selection !== 'optional-filters') ||
    ledger.filters.length > 14 ||
    (r.maximumPeakPhysicalQubits !== undefined &&
      (!Number.isSafeInteger(r.maximumPeakPhysicalQubits) || r.maximumPeakPhysicalQubits < 1)) ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 1_000_000
  )
    throw new RangeError('Invalid bounded projective QPE optimization');
  // Also validates all resource entries, labels, probabilities and complete tables.
  const original = evaluateProjectiveQpeCost(ledger);
  const a = boundedComplexRational(ledger.maxRationalBits);
  const p = (v: { readonly numerator: string; readonly denominator: string }) => {
    const parsed = parseExactProbabilityFraction(
      v.numerator,
      v.denominator,
      ledger.maxRationalBits,
    );
    return a.f(parsed.p, parsed.q);
  };
  const minimum = p(r.minimumQualifiedProbability);
  const n = ledger.filters.length,
    states = 2 ** n;
  // One mass-vector update and two reductions per state, plus every subset edge
  // and candidate check. Reserve the entire deterministic census before allocation.
  const work =
    states * (3 * ledger.levels.length + 1) +
    (n === 0 ? 0 : (states / 2) * n) +
    (r.maximumPeakPhysicalQubits === undefined ? 0 : states);
  if (work > r.maxWork)
    return {
      status: 'work-budget-exhausted' as const,
      requiredWork: work,
      original,
      optimum: null,
    };
  const z = a.f(0n);
  const cost = (resource: ProjectiveQpeResources) =>
    a.f(BigInt(resource.ticks) * (r.objective === 'ticks' ? 1n : BigInt(resource.physicalQubits)));
  const compare = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
  const ratios = ledger.filters.map((filter) => {
    const byId = new Map(filter.survival.map((x) => [x.levelId, p(x.probability)]));
    return ledger.levels.map((level) => byId.get(level.id)!);
  });
  const target = ledger.levels.map((level) => (level.target ? p(level.qpeTargetReadout) : z));
  const vectors: SignedRational[][] = [ledger.levels.map((level) => p(level.initialMass))];
  const reach: SignedRational[] = [],
    qualified: SignedRational[] = [];
  const best: Array<SignedRational | undefined> = [cost(ledger.preparation)];
  const parent: number[] = [];
  let winner: { mask: number; ratio: SignedRational } | null = null;
  // Positive qualified mass implies every selected filter is reached.
  // The peak is an order-independent subset property, charged once per
  // state only in the explicit peak-cap mode.
  const peaks: number[] = [];
  for (let mask = 0; mask < states; mask++) {
    if (mask !== 0) {
      const bit = mask & -mask,
        i = 31 - Math.clz32(bit);
      vectors[mask] = vectors[mask ^ bit]!.map((mass, j) => a.mul(mass, ratios[i]![j]!));
    }
    if (r.maximumPeakPhysicalQubits !== undefined) {
      if (mask === 0)
        peaks[0] = Math.max(
          ledger.preparation.physicalQubits,
          ledger.phaseEstimation.physicalQubits,
        );
      else {
        const bit = mask & -mask,
          i = 31 - Math.clz32(bit);
        peaks[mask] = Math.max(peaks[mask ^ bit]!, ledger.filters[i]!.resources.physicalQubits);
      }
    }
    reach[mask] = vectors[mask]!.reduce((sum, x) => a.add(sum, x), z);
    qualified[mask] = vectors[mask]!.reduce((sum, x, i) => a.add(sum, a.mul(x, target[i]!)), z);
    const prefix = best[mask]!;
    if (
      (r.selection === 'optional-filters' || mask === states - 1) &&
      (r.maximumPeakPhysicalQubits === undefined || peaks[mask]! <= r.maximumPeakPhysicalQubits) &&
      qualified[mask]!.n > 0n &&
      compare(qualified[mask]!, minimum) >= 0n
    ) {
      const perAttempt = a.add(prefix, a.mul(reach[mask]!, cost(ledger.phaseEstimation)));
      const q = qualified[mask]!;
      const ratio = a.mul(perAttempt, a.f(q.d, q.n));
      if (winner === null || compare(ratio, winner.ratio) < 0n) winner = { mask, ratio };
    }
    for (let i = 0; i < n; i++) {
      const bit = 1 << i;
      if (mask & bit) continue;
      const next = mask | bit,
        candidate = a.add(prefix, a.mul(reach[mask]!, cost(ledger.filters[i]!.resources)));
      const previous = best[next];
      if (previous === undefined || compare(candidate, previous) < 0n) {
        best[next] = candidate;
        parent[next] = i;
      }
    }
  }
  if (winner === null)
    return { status: 'no-qualified-route' as const, requiredWork: work, original, optimum: null };
  const order: number[] = [];
  for (let mask = winner.mask; mask !== 0;) {
    const i = parent[mask]!;
    order.push(i);
    mask ^= 1 << i;
  }
  order.reverse();
  const filters = order.map((i) => ledger.filters[i]!);
  const replay = evaluateProjectiveQpeCost({ ...ledger, filters });
  const replayCost =
    r.objective === 'ticks'
      ? replay.projected.expectedTicksPerQualified
      : replay.projected.expectedVolumePerQualified;
  if (
    replayCost === null ||
    BigInt(replayCost.numerator) * winner.ratio.d !==
      winner.ratio.n * BigInt(replayCost.denominator)
  )
    throw new Error('Projective QPE subset optimum replay mismatch');
  return {
    status: 'optimal-for-declared-model' as const,
    requiredWork: work,
    original,
    optimum: { order: filters.map((x) => x.id), replay },
    scope: 'finite-commuting-diagonal-filter-order-and-subset-not-hardware' as const,
  };
}
