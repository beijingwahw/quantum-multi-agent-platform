import { boundedComplexRational, type SignedRational } from './bounded-complex-rational.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import type {
  ProjectiveQpeFilterOptimizationRequest,
  optimizeProjectiveQpeFilters,
} from './projective-qpe-filter-optimization.js';
import type { ProjectiveQpeResources } from './projective-qpe-cost-ledger.js';
import { verifyProjectiveQpeCost } from './projective-qpe-cost-ledger-replay.js';
export interface ProjectiveQpeFilterOptimizationReplayReport {
  readonly valid: boolean;
  readonly status:
    | 'verified'
    | 'verified-primary-budget-withheld'
    | 'independent-work-exhausted'
    | 'proof-mismatch';
  readonly error: string | null;
  readonly independentWork: number;
}
/** Independent last-filter predecessor recurrence, using direct
 * per-subset products of original survival probabilities instead of
 * producer's prefix mass-vector updates and outgoing relaxations. */
export function verifyProjectiveQpeFilterOptimization(
  r: ProjectiveQpeFilterOptimizationRequest,
  e: ReturnType<typeof optimizeProjectiveQpeFilters>,
  maxIndependentWork: number,
): ProjectiveQpeFilterOptimizationReplayReport {
  let independentWork = 0;
  try {
    const l = r.ledger,
      n = l.filters.length,
      states = 2 ** n;
    if (
      !['ticks', 'qubit-ticks'].includes(r.objective) ||
      !['all-filters', 'optional-filters'].includes(r.selection) ||
      n > 14 ||
      (r.maximumPeakPhysicalQubits !== undefined &&
        (!Number.isSafeInteger(r.maximumPeakPhysicalQubits) || r.maximumPeakPhysicalQubits < 1)) ||
      !Number.isSafeInteger(r.maxWork) ||
      r.maxWork < 1 ||
      r.maxWork > 1000000 ||
      !Number.isSafeInteger(maxIndependentWork) ||
      maxIndependentWork < 1 ||
      maxIndependentWork > 20000000
    )
      throw new Error('Invalid independent QPE subset bounds');
    const original = verifyProjectiveQpeCost(l, e.original);
    if (!original.valid) throw new Error(original.error ?? 'Original QPE ledger mismatch');
    const a = boundedComplexRational(l.maxRationalBits),
      zero = a.f(0n);
    const prob = (x: { numerator: string; denominator: string }) => {
      const v = parseExactProbabilityFraction(x.numerator, x.denominator, l.maxRationalBits);
      return a.f(v.p, v.q);
    };
    const minimum = prob(r.minimumQualifiedProbability);
    const primary =
      states * (3 * l.levels.length + 1) +
      (n === 0 ? 0 : (states / 2) * n) +
      (r.maximumPeakPhysicalQubits === undefined ? 0 : states);
    if (e.requiredWork !== primary) throw new Error('Primary subset census work mismatch');
    if (primary > r.maxWork) {
      if (e.status !== 'work-budget-exhausted' || !Object.is(e.optimum, null))
        throw new Error('Primary work refusal mismatch');
      return {
        valid: true,
        status: 'verified-primary-budget-withheld',
        error: null,
        independentWork,
      };
    }
    const required =
      states * (l.levels.length * (n + 3) + 1) +
      (n === 0 ? 0 : (states / 2) * n) +
      (r.maximumPeakPhysicalQubits === undefined ? 0 : states * (n + 1));
    if (required > maxIndependentWork)
      return {
        valid: false,
        status: 'independent-work-exhausted',
        error: 'Independent exact subset census work exhausted',
        independentWork,
      };
    independentWork = required;
    const masses = l.levels.map((x) => prob(x.initialMass)),
      target = l.levels.map((x) => (x.target ? prob(x.qpeTargetReadout) : zero)),
      rates = l.filters.map((f) => {
        const byId = new Map(f.survival.map((v) => [v.levelId, prob(v.probability)]));
        return l.levels.map((x) => byId.get(x.id)!);
      });
    const reach: SignedRational[] = [],
      qualified: SignedRational[] = [],
      best: SignedRational[] = [];
    const compare = (x: SignedRational, y: SignedRational) => x.n * y.d - y.n * x.d;
    const cost = (x: ProjectiveQpeResources) =>
      a.f(BigInt(x.ticks) * (r.objective === 'ticks' ? 1n : BigInt(x.physicalQubits)));
    let winner: { mask: number; ratio: SignedRational } | null = null;
    for (let mask = 0; mask < states; mask++) {
      let pass = zero,
        hit = zero;
      for (let i = 0; i < l.levels.length; i++) {
        let p = masses[i]!;
        for (let j = 0; j < n; j++) if (mask & (1 << j)) p = a.mul(p, rates[j]![i]!);
        pass = a.add(pass, p);
        hit = a.add(hit, a.mul(p, target[i]!));
      }
      reach.push(pass);
      qualified.push(hit);
      if (mask === 0) best.push(cost(l.preparation));
      else {
        let min: SignedRational | null = null;
        for (let j = 0; j < n; j++)
          if (mask & (1 << j)) {
            const before = mask ^ (1 << j);
            const v = a.add(best[before]!, a.mul(reach[before]!, cost(l.filters[j]!.resources)));
            if (!min || compare(v, min) < 0n) min = v;
          }
        if (!min) throw new Error('Missing independent last-filter predecessor');
        best.push(min);
      }
      const peak =
        r.maximumPeakPhysicalQubits === undefined
          ? 0
          : Math.max(
              l.preparation.physicalQubits,
              l.phaseEstimation.physicalQubits,
              ...l.filters.flatMap((f, i) =>
                (mask & (1 << i)) !== 0 ? [f.resources.physicalQubits] : [],
              ),
            );
      if (
        (r.selection === 'optional-filters' || mask === states - 1) &&
        hit.n > 0n &&
        compare(hit, minimum) >= 0n &&
        (r.maximumPeakPhysicalQubits === undefined || peak <= r.maximumPeakPhysicalQubits)
      ) {
        const ratio = a.mul(
          a.add(best[mask]!, a.mul(pass, cost(l.phaseEstimation))),
          a.f(hit.d, hit.n),
        );
        if (!winner || compare(ratio, winner.ratio) < 0n) winner = { mask, ratio };
      }
    }
    if (!winner) {
      if (e.status !== 'no-qualified-route' || !Object.is(e.optimum, null))
        throw new Error('Independent no-qualified-route mismatch');
      return { valid: true, status: 'verified', error: null, independentWork };
    }
    if (
      e.status !== 'optimal-for-declared-model' ||
      !Object.is(e.scope, 'finite-commuting-diagonal-filter-order-and-subset-not-hardware')
    )
      throw new Error('Independent subset optimum status or scope mismatch');
    const order = e.optimum.order.map((id) => l.filters.findIndex((f) => f.id === id));
    if (
      order.some((i) => i < 0) ||
      new Set(order).size !== order.length ||
      order.reduce((mask, i) => mask | (1 << i), 0) !== winner.mask
    )
      throw new Error('Original selected subset differs from independent optimum');
    const replay = verifyProjectiveQpeCost(
      { ...l, filters: order.map((i) => l.filters[i]!) },
      e.optimum.replay,
    );
    if (!replay.valid)
      throw new Error(replay.error ?? 'Original optimum order ledger replay failed');
    if (
      r.maximumPeakPhysicalQubits !== undefined &&
      e.optimum.replay.projected.peakPhysicalQubits > r.maximumPeakPhysicalQubits
    )
      throw new Error('Selected route exceeds original peak qubit cap');
    const selectedCost =
      r.objective === 'ticks'
        ? e.optimum.replay.projected.expectedTicksPerQualified
        : e.optimum.replay.projected.expectedVolumePerQualified;
    if (
      selectedCost === null ||
      BigInt(selectedCost.numerator) * winner.ratio.d !==
        winner.ratio.n * BigInt(selectedCost.denominator)
    )
      throw new Error('Original selected order cost differs from independent exact optimum');
    return { valid: true, status: 'verified', error: null, independentWork };
  } catch (error) {
    return {
      valid: false,
      status: 'proof-mismatch',
      error: error instanceof Error ? error.message : String(error),
      independentWork,
    };
  }
}
