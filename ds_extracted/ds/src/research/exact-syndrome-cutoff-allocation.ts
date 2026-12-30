import {
  validateSyndromePartition,
  type SyndromeCheck,
  type SyndromeGroup,
} from './syndrome-partition.js';
import { certifyExactSequentialHeralding } from './exact-sequential-heralding.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ExactSyndromeCutoffAllocationRequest {
  readonly moduleCount: number;
  readonly checks: readonly SyndromeCheck[];
  readonly groups: readonly SyndromeGroup[];
  readonly profiles: ReadonlyArray<{
    readonly checkId: string;
    readonly trialProbability: Fraction;
    readonly bufferSlots: number;
  }>;
  readonly maximumRoundSlots: number;
  readonly cutoffRanges: ReadonlyArray<{
    readonly minimumSlots: number;
    readonly maximumSlots: number;
  }>;
  readonly targetAllAcquired: Fraction;
  readonly crossCheckAssumption?: 'independent-across-checks' | 'marginal-only-union-bound';
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
/** Exact bounded allocation of static subset cutoff durations. The product
 * objective is explicitly conditional on independent acquisition across
 * checks and subsets; it is not logical decoding success. */
export function optimizeExactSyndromeCutoffs(input: ExactSyndromeCutoffAllocationRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const assumption: unknown = r.crossCheckAssumption ?? 'independent-across-checks';
  if (
    (assumption !== 'independent-across-checks' && assumption !== 'marginal-only-union-bound') ||
    r.checks.length > 64 ||
    r.groups.length > 32 ||
    r.profiles.length !== r.checks.length ||
    r.cutoffRanges.length !== r.groups.length ||
    !safe(r.maximumRoundSlots, 0, 128) ||
    !safe(r.maxRationalBits, 1, 16384) ||
    !safe(r.maxWork, 1, 2000000) ||
    !validateSyndromePartition(r.moduleCount, r.checks, r.groups).valid
  )
    throw new RangeError('Invalid bounded exact syndrome cutoff allocation');
  const bits = r.maxRationalBits,
    target = parseExactProbabilityFraction(
      r.targetAllAcquired.numerator,
      r.targetAllAcquired.denominator,
      bits,
    ),
    zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits);
  const profiles = new Map<string, ExactSyndromeCutoffAllocationRequest['profiles'][number]>();
  for (const p of r.profiles) {
    if (profiles.has(p.checkId) || !safe(p.bufferSlots, 0, 128))
      throw new RangeError('Invalid exact syndrome acquisition profile');
    parseExactProbabilityFraction(
      p.trialProbability.numerator,
      p.trialProbability.denominator,
      bits,
    );
    profiles.set(p.checkId, p);
  }
  const checks = new Map(r.checks.map((c) => [c.id, c]));
  if ([...checks].some(([id, c]) => !profiles.has(id) || c.modules.length > 128))
    throw new RangeError('Incomplete or unsupported exact syndrome acquisition profile');
  for (const range of r.cutoffRanges)
    if (!safe(range.minimumSlots, 0, 128) || !safe(range.maximumSlots, range.minimumSlots, 128))
      throw new RangeError('Invalid exact subset cutoff range');
  const scope =
    assumption === 'independent-across-checks'
      ? ('exact-fixed-cutoff-declared-independent-check-acquisition-not-logical-qec-reliability' as const)
      : ('exact-fixed-cutoff-cross-check-dependence-agnostic-union-lower-bound-not-logical-qec-reliability' as const);
  let work = 0;
  class Exhausted extends Error {
    readonly reason: 'work-budget-exhausted' | 'rational-budget-exhausted';
    constructor(reason: 'work-budget-exhausted' | 'rational-budget-exhausted') {
      super(reason);
      this.reason = reason;
    }
  }
  const charge = () => {
    if (work === r.maxWork) throw new Exhausted('work-budget-exhausted');
    work++;
  };
  const combine = (a: ExactProbability, b: ExactProbability) => {
    charge();
    const denominator = a.q * b.q;
    if (assumption === 'independent-across-checks')
      return exactProbability(a.p * b.p, denominator, bits);
    const numerator = a.p * b.q + b.p * a.q - denominator;
    return numerator <= 0n ? zero : exactProbability(numerator, denominator, bits);
  };
  const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
  type State = {
    probability: ExactProbability;
    cutoffs: number[];
    subsetProbabilities: Fraction[];
  };
  let frontier = new Map<number, State>([
    [0, { probability: one, cutoffs: [], subsetProbabilities: [] }],
  ]);
  try {
    for (const [i, group] of r.groups.entries()) {
      const range = r.cutoffRanges[i]!,
        options: Array<{ slots: number; prob: ExactProbability }> = [];
      for (
        let slots = range.minimumSlots;
        slots <= Math.min(range.maximumSlots, r.maximumRoundSlots);
        slots++
      ) {
        let prob = one;
        for (const id of group.checkIds) {
          const p = profiles.get(id)!;
          if (slots < p.bufferSlots) {
            prob = zero;
            break;
          }
          charge();
          if (work === r.maxWork) throw new Exhausted('work-budget-exhausted');
          const c = certifyExactSequentialHeralding({
            weight: checks.get(id)!.modules.length,
            trialProbability: p.trialProbability,
            trialSlots: slots - p.bufferSlots,
            maxRationalBits: bits,
            maxWork: r.maxWork - work,
          });
          if (c.certificate === null) throw new Exhausted(c.status);
          work += c.certificate.work;
          const q = parseExactProbabilityFraction(
            c.certificate.success.numerator,
            c.certificate.success.denominator,
            bits,
          );
          prob = combine(prob, q);
        }
        options.push({ slots, prob });
      }
      const next = new Map<number, State>();
      for (const [elapsed, state] of frontier)
        for (const option of options) {
          charge();
          const total = elapsed + option.slots;
          if (total > r.maximumRoundSlots) continue;
          const prob = combine(state.probability, option.prob),
            old = next.get(total);
          if (!old || cmp(prob, old.probability) > 0n)
            next.set(total, {
              probability: prob,
              cutoffs: [...state.cutoffs, option.slots],
              subsetProbabilities: [
                ...state.subsetProbabilities,
                serializeExactProbability(option.prob),
              ],
            });
        }
      frontier = next;
      if (frontier.size === 0)
        return { status: 'no-declared-feasible-cutoff' as const, scope, certificate: null };
    }
    let chosen: State | undefined,
      totalSlots = 0;
    for (const [elapsed, state] of frontier)
      if (
        !chosen ||
        cmp(state.probability, chosen.probability) > 0n ||
        (cmp(state.probability, chosen.probability) === 0n && elapsed < totalSlots)
      ) {
        chosen = state;
        totalSlots = elapsed;
      }
    if (!chosen) throw new Error('Completed cutoff frontier empty');
    return {
      status: 'certified-optimal-fixed-cutoffs' as const,
      scope,
      certificate: {
        totalSlots,
        cutoffs: chosen.cutoffs,
        crossCheckAssumption: assumption,
        subsetProbabilities:
          assumption === 'independent-across-checks' ? chosen.subsetProbabilities : null,
        subsetAcquisitionLowerBounds: chosen.subsetProbabilities,
        allAcquiredProbability:
          assumption === 'independent-across-checks'
            ? serializeExactProbability(chosen.probability)
            : null,
        allAcquiredLowerBound: serializeExactProbability(chosen.probability),
        meetsDeclaredTarget: cmp(chosen.probability, target) >= 0n,
        work,
        empiricalHardwareClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted) return { status: e.reason, scope, certificate: null };
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return { status: 'rational-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
