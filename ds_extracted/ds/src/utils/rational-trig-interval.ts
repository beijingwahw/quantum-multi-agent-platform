/** Directed fixed-point intervals for sin/cos of rational multiples of pi.
 * BigInt arithmetic only; use Machin's identity with alternating arctan
 * series, then alternating Taylor series on the first quadrant.
 * Endpoints represent integers divided by 2^224. */
export const TRIG_INTERVAL_SCALE = 1n << 224n;
export interface FixedTrigInterval {
  readonly lower: bigint;
  readonly upper: bigint;
}
const S = TRIG_INTERVAL_SCALE;
function ceiling(n: bigint, d: bigint): bigint {
  return (n + d - 1n) / d;
}
function neg(x: FixedTrigInterval): FixedTrigInterval {
  return { lower: -x.upper, upper: -x.lower };
}
function atanReciprocal(q: bigint, terms: number): FixedTrigInterval {
  let lo = 0n,
    hi = 0n,
    power = q;
  for (let i = 0; i < terms; i++) {
    const den = BigInt(2 * i + 1) * power,
      l = S / den,
      u = ceiling(S, den);
    if (i % 2 === 0) {
      lo += l;
      hi += u;
    } else {
      lo -= u;
      hi -= l;
    }
    power *= q * q;
  }
  const remainder = ceiling(S, BigInt(2 * terms + 1) * power);
  if (terms % 2 === 0) hi += remainder;
  else lo -= remainder;
  return { lower: lo, upper: hi };
}
function makePi(): FixedTrigInterval {
  const a = atanReciprocal(5n, 56),
    b = atanReciprocal(239n, 16);
  return { lower: 16n * a.lower - 4n * b.upper, upper: 16n * a.upper - 4n * b.lower };
}
const PI = makePi();
export function piFixedInterval(): FixedTrigInterval {
  return { ...PI };
}
function firstQuadrant(n: bigint, d: bigint) {
  if (n === 0n) return { cos: { lower: S, upper: S }, sin: { lower: 0n, upper: 0n } };
  const xlo = (PI.lower * n) / d,
    xhi = ceiling(PI.upper * n, d),
    lo2 = xlo * xlo,
    hi2 = xhi * xhi,
    S2 = S * S;
  const series = (sine: boolean): FixedTrigInterval => {
    let tl = sine ? xlo : S,
      tu = sine ? xhi : S,
      lo = 0n,
      hi = 0n;
    // The alternating tails decrease from these truncation points on [0,pi/2].
    for (let i = 0; i < 32; i++) {
      if (i % 2 === 0) {
        lo += tl;
        hi += tu;
      } else {
        lo -= tu;
        hi -= tl;
      }
      const d = BigInt(sine ? (2 * i + 2) * (2 * i + 3) : (2 * i + 1) * (2 * i + 2)) * S2;
      tl = (tl * lo2) / d;
      tu = ceiling(tu * hi2, d);
    }
    hi += tu;
    return { lower: lo < 0n ? 0n : lo, upper: hi > S ? S : hi };
  };
  return { cos: series(false), sin: series(true) };
}
/** Exact cardinal angles, rigorous directed intervals otherwise. Bounded
 * rational denominator, not an arbitrary floating-point trig function. */
export function rationalPiTrigIntervals(numerator: bigint, denominator: bigint) {
  if (denominator <= 0n || denominator.toString(2).length > 256)
    throw new RangeError('Invalid bounded rational trig denominator');
  const n = ((numerator % (2n * denominator)) + 2n * denominator) % (2n * denominator);
  const quadrant = (2n * n) / denominator,
    rem = 2n * n - quadrant * denominator;
  const reflect = 2n * rem > denominator,
    r = reflect ? denominator - rem : rem;
  let base = firstQuadrant(r, 2n * denominator);
  if (2n * r === denominator) {
    const lower = base.cos.lower > base.sin.lower ? base.cos.lower : base.sin.lower,
      upper = base.cos.upper < base.sin.upper ? base.cos.upper : base.sin.upper;
    if (lower > upper) throw new Error('Invalid equal-angle enclosure');
    base = { cos: { lower, upper }, sin: { lower, upper } };
  }
  if (reflect) base = { cos: base.sin, sin: base.cos };
  switch (Number(quadrant)) {
    case 0:
      return base;
    case 1:
      return { cos: neg(base.sin), sin: base.cos };
    case 2:
      return { cos: neg(base.cos), sin: neg(base.sin) };
    case 3:
      return { cos: base.sin, sin: neg(base.cos) };
    default:
      throw new Error('Invalid trig quadrant');
  }
}
