import { parseExactProbabilityFraction, type ExactProbability } from './exact-probability.js';

export interface ProbabilityFractionInput {
  readonly numerator: number | string;
  readonly denominator: number | string;
}
export interface IndependentHitBudget {
  readonly singleHitProbability: ProbabilityFractionInput;
  readonly maxMissProbability: ProbabilityFractionInput;
  readonly maxShots: number;
  readonly precisionBits: number;
  readonly maxRationalBits: number;
}
function prepare(r: IndependentHitBudget) {
  if (
    !Number.isSafeInteger(r.maxShots) ||
    r.maxShots < 0 ||
    !Number.isSafeInteger(r.precisionBits) ||
    r.precisionBits < 1 ||
    r.precisionBits > 4096
  )
    throw new RangeError('Invalid independent-shot or precision budget');
  const p = parseExactProbabilityFraction(
      r.singleHitProbability.numerator,
      r.singleHitProbability.denominator,
      r.maxRationalBits,
    ),
    delta = parseExactProbabilityFraction(
      r.maxMissProbability.numerator,
      r.maxMissProbability.denominator,
      r.maxRationalBits,
    );
  const q = { p: p.q - p.p, q: p.q };
  return { q, delta };
}
type Interval = { lower: bigint; upper: bigint; denominator: bigint };
function compareMiss(
  q: ExactProbability,
  delta: ExactProbability,
  shots: number,
  bits: number,
  rationalBits: number,
) {
  // A directly bounded rational exponent is sometimes sharper, especially at equality.
  let interval: Interval;
  let method: 'exact-rational' | 'outward-dyadic';
  if (shots === 0) {
    interval = { lower: 1n, upper: 1n, denominator: 1n };
    method = 'exact-rational';
  } else if (q.p === 0n || q.p === q.q) {
    const n = q.p === 0n ? 0n : 1n;
    interval = { lower: n, upper: n, denominator: 1n };
    method = 'exact-rational';
  } else if (BigInt(q.q.toString(2).length) * BigInt(shots) <= BigInt(rationalBits)) {
    const power = BigInt(shots),
      n = q.p ** power,
      d = q.q ** power;
    interval = { lower: n, upper: n, denominator: d };
    method = 'exact-rational';
  } else {
    const scale = 1n << BigInt(bits),
      floor = (x: bigint, y: bigint) => x / y,
      ceil = (x: bigint, y: bigint) => (x + y - 1n) / y;
    let lower = scale,
      upper = scale,
      lo = floor(q.p * scale, q.q),
      hi = ceil(q.p * scale, q.q),
      n = BigInt(shots);
    while (n > 0n) {
      if ((n & 1n) !== 0n) {
        lower = floor(lower * lo, scale);
        upper = ceil(upper * hi, scale);
      }
      n >>= 1n;
      if (n > 0n) {
        lo = floor(lo * lo, scale);
        hi = ceil(hi * hi, scale);
      }
    }
    interval = { lower, upper, denominator: scale };
    method = 'outward-dyadic';
  }
  const { lower, upper, denominator } = interval;
  const status =
    upper * delta.q <= delta.p * denominator
      ? 'certified-within-tolerance'
      : lower * delta.q > delta.p * denominator || (delta.p === 0n && q.p > 0n)
        ? 'certified-exceeds-tolerance'
        : 'unresolved-precision';
  return {
    shots,
    status,
    method,
    lowerNumerator: lower.toString(),
    upperNumerator: upper.toString(),
    denominator: denominator.toString(),
  };
}
/** Exact or outward-rounded bounds on (1-p)^N. No logarithm, underflow,
 * or giant rational exponent is accepted as a confidence proof. The result
 * is conditional on an identical independent Bernoulli law; not measured
 * device confidence or a guarantee about a deterministic PRNG stream. */
export function certifyIndependentHitBudget(r: IndependentHitBudget) {
  const { q, delta } = prepare(r);
  return {
    ...compareMiss(q, delta, r.maxShots, r.precisionBits, r.maxRationalBits),
    assumptions: 'identical-independent-Bernoulli-trials' as const,
    precisionBits: r.precisionBits,
    maxRationalBits: r.maxRationalBits,
    tolerance: { numerator: delta.p.toString(), denominator: delta.q.toString() },
    singleHitProbability: { numerator: (q.q - q.p).toString(), denominator: q.q.toString() },
  };
}
export function minimizeIndependentHitBudget(r: IndependentHitBudget) {
  const { q, delta } = prepare(r);
  const check = (n: number) => compareMiss(q, delta, n, r.precisionBits, r.maxRationalBits);
  const zero = check(0);
  if (zero.status === 'certified-within-tolerance')
    return { status: 'minimal-certified' as const, shots: 0, admitted: zero, prior: null };
  const high = check(r.maxShots);
  if (high.status !== 'certified-within-tolerance')
    return {
      status:
        high.status === 'certified-exceeds-tolerance'
          ? ('insufficient-shots' as const)
          : ('unresolved-precision' as const),
      shots: null,
      admitted: null,
      prior: high,
    };
  let lo = 0,
    hi = r.maxShots;
  while (hi - lo > 1) {
    const mid = lo + Math.floor((hi - lo) / 2),
      test = check(mid);
    if (test.status === 'unresolved-precision')
      return {
        status: 'unresolved-precision' as const,
        shots: null,
        admitted: check(hi),
        prior: check(lo),
      };
    if (test.status === 'certified-within-tolerance') hi = mid;
    else lo = mid;
  }
  return { status: 'minimal-certified' as const, shots: hi, admitted: check(hi), prior: check(lo) };
}
