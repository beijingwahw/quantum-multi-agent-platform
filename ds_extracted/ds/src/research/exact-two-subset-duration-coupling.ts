import {
  exactProbability,
  addExactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
  type ExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface DurationMass {
  /** null represents failed acquisition or an unbounded completion time. */
  readonly slots: number | null;
  readonly probability: Fraction;
}
export interface ExactTwoSubsetDurationCouplingRequest {
  readonly first: readonly DurationMass[];
  readonly second: readonly DurationMass[];
  readonly deadline: number;
  readonly maxRationalBits: number;
  readonly maxWork: number;
}
/** Sharp arbitrary-dependence lower bound for two nonnegative integer
 * completion durations. A greedy worst-case coupling and an independent
 * Fréchet cut certificate must agree exactly. */
export function certifyExactTwoSubsetDurationCoupling(
  input: ExactTwoSubsetDurationCouplingRequest,
) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.deadline, 0, 128) ||
    !safe(r.maxRationalBits, 1, 16384) ||
    !safe(r.maxWork, 1, 1000000) ||
    !safe(r.first.length, 1, 130) ||
    !safe(r.second.length, 1, 130)
  )
    throw new RangeError('Invalid bounded two-subset duration coupling');
  const bits = r.maxRationalBits,
    zero = exactProbability(0n, 1n, bits),
    one = exactProbability(1n, 1n, bits);
  const cmp = (a: ExactProbability, b: ExactProbability) => a.p * b.q - b.p * a.q;
  const parse = (x: Fraction) => parseExactProbabilityFraction(x.numerator, x.denominator, bits);
  const value = (s: number | null) => s ?? Number.POSITIVE_INFINITY;
  let work = 0;
  class Exhausted extends Error {}
  const charge = () => {
    if (work === r.maxWork) throw new Exhausted();
    work++;
  };
  const add = (a: ExactProbability, b: ExactProbability) => {
    charge();
    return addExactProbability(a, b, bits);
  };
  const sub = (a: ExactProbability, b: ExactProbability) => {
    charge();
    return exactProbability(a.p * b.q - b.p * a.q, a.q * b.q, bits);
  };
  const scope =
    'sharp-two-subset-deadline-bound-over-all-declared-marginal-couplings-not-physical-qec' as const;
  try {
    function marginal(rows: readonly DurationMass[]) {
      const seen = new Set<number | null>();
      let total = zero;
      const result = rows.map((x) => {
        if ((x.slots !== null && !safe(x.slots, 0, 128)) || seen.has(x.slots))
          throw new RangeError('Invalid or duplicate duration support');
        seen.add(x.slots);
        const mass = parse(x.probability);
        total = add(total, mass);
        return { slots: x.slots, mass, remaining: mass };
      });
      if (cmp(total, one) !== 0n) throw new RangeError('Duration marginal must sum to one');
      return result;
    }
    const a = marginal(r.first).sort((x, y) => value(x.slots) - value(y.slots));
    const b = marginal(r.second).sort((x, y) => value(y.slots) - value(x.slots));
    const coupling: Array<{
      firstSlots: number | null;
      secondSlots: number | null;
      probability: Fraction;
    }> = [];
    let good = zero;
    function transfer(x: (typeof a)[number], y: (typeof b)[number]) {
      charge();
      const mass = cmp(x.remaining, y.remaining) <= 0n ? x.remaining : y.remaining;
      if (mass.p === 0n) throw new Error('Zero duration coupling transfer');
      x.remaining = sub(x.remaining, mass);
      y.remaining = sub(y.remaining, mass);
      coupling.push({
        firstSlots: x.slots,
        secondSlots: y.slots,
        probability: serializeExactProbability(mass),
      });
      if (value(x.slots) + value(y.slots) <= r.deadline) good = add(good, mass);
    }
    // The smallest remaining first duration can only be paired badly
    // with a largest second duration, if any. Spend that capacity first.
    let j = 0;
    for (const x of a)
      while (x.remaining.p > 0n) {
        while (j < b.length && b[j]!.remaining.p === 0n) j++;
        if (j === b.length || value(x.slots) + value(b[j]!.slots) <= r.deadline) break;
        transfer(x, b[j]!);
      }
    j = 0;
    for (const x of a)
      while (x.remaining.p > 0n) {
        while (j < b.length && b[j]!.remaining.p === 0n) j++;
        if (j === b.length) throw new Error('Incomplete residual duration coupling');
        if (value(x.slots) + value(b[j]!.slots) > r.deadline)
          throw new Error('Greedy duration coupling left a bad residual pair');
        transfer(x, b[j]!);
      }
    if (b.some((x) => x.remaining.p !== 0n)) throw new Error('Duration coupling marginal residue');
    let lower = zero,
      cut = 0;
    const cdf = (rows: typeof a, t: number) =>
      rows.reduce((sum, x) => (value(x.slots) <= t ? add(sum, x.mass) : sum), zero);
    for (let t = 0; t <= r.deadline; t++) {
      charge();
      const x = cdf(a, t),
        y = cdf(b, r.deadline - t),
        d = x.q * y.q,
        n = x.p * y.q + y.p * x.q - d;
      const bound = n <= 0n ? zero : exactProbability(n, d, bits);
      if (cmp(bound, lower) > 0n) {
        lower = bound;
        cut = t;
      }
    }
    if (cmp(lower, good) !== 0n)
      throw new Error('Worst-case duration coupling disagrees with exact Fréchet cut');
    return {
      status: 'certified-sharp-lower-bound' as const,
      scope,
      certificate: {
        deadline: r.deadline,
        firstCut: cut,
        secondCut: r.deadline - cut,
        minimumCompleteByDeadline: serializeExactProbability(good),
        coupling,
        work,
        empiricalHardwareClaimAllowed: false as const,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'work-budget-exhausted' as const, scope, certificate: null };
    if (e instanceof RangeError && e.message.includes('rational bit budget exceeded'))
      return { status: 'rational-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
