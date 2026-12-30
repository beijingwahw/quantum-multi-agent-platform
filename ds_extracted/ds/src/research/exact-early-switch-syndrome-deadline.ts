import { validateSyndromePartition } from './syndrome-partition.js';
import { certifyExactSequentialHeralding } from './exact-sequential-heralding.js';
import type { ExactSyndromeCutoffAllocationRequest } from './exact-syndrome-cutoff-allocation.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  addExactProbability,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
export interface EarlySwitchSyndromeDeadlineRequest extends Omit<
  ExactSyndromeCutoffAllocationRequest,
  'crossCheckAssumption'
> {
  readonly assumption: 'independent-check-acquisition-and-subset-durations';
}
/** Exact declared early switch upon every check completing in a subset,
 * with a minimum dwell and maximum cap; failed subsets contribute no success.
 * Convolution counts only complete all-acquired paths within the deadline. */
export function certifyEarlySwitchSyndromeDeadline(input: EarlySwitchSyndromeDeadlineRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  const assumption: unknown = r.assumption;
  if (
    assumption !== 'independent-check-acquisition-and-subset-durations' ||
    r.checks.length > 64 ||
    r.groups.length > 32 ||
    r.profiles.length !== r.checks.length ||
    r.cutoffRanges.length !== r.groups.length ||
    !safe(r.maximumRoundSlots, 0, 128) ||
    !safe(r.maxRationalBits, 1, 16384) ||
    !safe(r.maxWork, 1, 2000000) ||
    !validateSyndromePartition(r.moduleCount, r.checks, r.groups).valid
  )
    throw new RangeError('Invalid bounded early-switch syndrome deadline');
  const bits = r.maxRationalBits,
    zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits);
  const parse = (x: { numerator: string; denominator: string }) =>
    parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const target = parse(r.targetAllAcquired);
  const profiles = new Map<string, EarlySwitchSyndromeDeadlineRequest['profiles'][number]>();
  for (const p of r.profiles) {
    if (profiles.has(p.checkId) || !safe(p.bufferSlots, 0, 128))
      throw new RangeError('Invalid early-switch acquisition profile');
    parse(p.trialProbability);
    profiles.set(p.checkId, p);
  }
  const checks = new Map(r.checks.map((c) => [c.id, c]));
  if ([...checks].some(([id, c]) => !profiles.has(id) || c.modules.length > 128))
    throw new RangeError('Incomplete early-switch acquisition profiles');
  for (const range of r.cutoffRanges)
    if (!safe(range.minimumSlots, 0, 128) || !safe(range.maximumSlots, range.minimumSlots, 128))
      throw new RangeError('Invalid early-switch subset cap');
  const scope =
    'exact-declared-independent-early-completion-switch-deadline-probability-not-logical-qec' as const;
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
  const add = (a: ExactProbability, b: ExactProbability) => {
    charge();
    return addExactProbability(a, b, bits);
  };
  const mul = (a: ExactProbability, b: ExactProbability) => {
    charge();
    return exactProbability(a.p * b.p, a.q * b.q, bits);
  };
  const sub = (a: ExactProbability, b: ExactProbability) => {
    charge();
    return exactProbability(a.p * b.q - b.p * a.q, a.q * b.q, bits);
  };
  let frontier = new Map<number, ExactProbability>([[0, one]]);
  try {
    for (const [i, group] of r.groups.entries()) {
      const range = r.cutoffRanges[i]!,
        distribution: Array<{ slots: number; mass: ExactProbability }> = [];
      let previous = zero;
      for (
        let slots = range.minimumSlots;
        slots <= Math.min(range.maximumSlots, r.maximumRoundSlots);
        slots++
      ) {
        let cdf = one;
        for (const id of group.checkIds) {
          const p = profiles.get(id)!;
          if (slots < p.bufferSlots) {
            cdf = zero;
            break;
          }
          charge();
          if (work === r.maxWork) throw new Exhausted('work-budget-exhausted');
          const h = certifyExactSequentialHeralding({
            weight: checks.get(id)!.modules.length,
            trialProbability: p.trialProbability,
            trialSlots: slots - p.bufferSlots,
            maxRationalBits: bits,
            maxWork: r.maxWork - work,
          });
          if (h.certificate === null) throw new Exhausted(h.status);
          work += h.certificate.work;
          cdf = mul(cdf, parse(h.certificate.success));
        }
        const mass = sub(cdf, previous);
        if (mass.p > 0n) distribution.push({ slots, mass });
        previous = cdf;
      }
      const next = new Map<number, ExactProbability>();
      for (const [elapsed, mass] of frontier)
        for (const outcome of distribution) {
          charge();
          const total = elapsed + outcome.slots;
          if (total > r.maximumRoundSlots) continue;
          next.set(total, add(next.get(total) ?? zero, mul(mass, outcome.mass)));
        }
      frontier = next;
    }
    let complete = zero;
    for (const mass of frontier.values()) complete = add(complete, mass);
    return {
      status: 'certified' as const,
      scope,
      certificate: {
        maximumRoundSlots: r.maximumRoundSlots,
        completeAllByDeadline: serializeExactProbability(complete),
        completionMass: [...frontier]
          .sort(([a], [b]) => a - b)
          .map(([slots, mass]) => ({ slots, probability: serializeExactProbability(mass) })),
        meetsDeclaredTarget: complete.p * target.q >= target.p * complete.q,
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
