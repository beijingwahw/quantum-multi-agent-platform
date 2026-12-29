import { createHash } from 'node:crypto';
import {
  boundedComplexRational,
  serializeSignedRational as ser,
  type SignedRational as R,
} from './bounded-complex-rational.js';
import type { EffectiveHamiltonianRational as Rational } from './quasidegenerate-effective-hamiltonian.js';

type Event =
  | { readonly targetDown: readonly number[] }
  | { readonly minimumPairs: number; readonly maximumPairs: number };
export interface GaussianIsingOutputMomentRequest {
  readonly qubits: number;
  /** Each unordered edge independently draws N(0,1), once per realization. */
  readonly edges: ReadonlyArray<{ readonly u: number; readonly v: number }>;
  readonly bipartiteLeft?: readonly number[];
  readonly event: Event;
  readonly comparisonEvent?: Event;
  readonly time: Rational;
  readonly thresholdProbability?: Rational;
  readonly maxWork?: number;
}
const S = 1n << 224n;
const ceil = (a: bigint, b: bigint) => (a + b - 1n) / b;
const popcount = (v: number) => {
  let n = 0;
  while (v) {
    v &= v - 1;
    n++;
  }
  return n;
};
interface Interval {
  lo: bigint;
  hi: bigint;
}
function subExp(x: R): Interval {
  if (x.n < 0n) throw new RangeError('Negative Gaussian characteristic exponent');
  if (x.n === 0n) return { lo: S, hi: S };
  // e>2, so x>=224 implies e^-x<2^-224.
  if (x.n >= 224n * x.d) return { lo: 0n, hi: 1n };
  let d = x.d,
    squarings = 0;
  while (x.n > d) {
    d *= 2n;
    squarings++;
  }
  const xl = (x.n * S) / d,
    xu = ceil(x.n * S, d);
  let tl = S,
    tu = S,
    lo = 0n,
    hi = 0n;
  for (let j = 0; j <= 80; j++) {
    if (j % 2 === 0) {
      lo += tl;
      hi += tu;
    } else {
      lo -= tu;
      hi -= tl;
    }
    const den = S * BigInt(j + 1);
    tl = (tl * xl) / den;
    tu = ceil(tu * xu, den);
  }
  lo -= tu; // next term is negative, and terms are decreasing on [0,1].
  lo = lo < 0n ? 0n : lo;
  hi = hi > S ? S : hi;
  for (let j = 0; j < squarings; j++) {
    lo = (lo * lo) / S;
    hi = ceil(hi * hi, S);
  }
  return { lo, hi };
}
/** Exact Gaussian Fourier moment polynomial, with a rigorous evaluation at
 * q=exp(-2 t²). This is an ideal ensemble statement inspired by
 * arXiv:2612.40968v1 Sec. II and Appendix B, not an efficient per-instance
 * coherently sampled distribution. The shared draw across two copies is
 * retained: averaging each copy separately would erase output covariance. */
export function certifyGaussianIsingOutputMoments(o: GaussianIsingOutputMomentRequest) {
  const n = o.qubits,
    work = o.maxWork ?? 5_000_000;
  if (
    !Number.isSafeInteger(n) ||
    n < 2 ||
    n > 8 ||
    !Number.isSafeInteger(work) ||
    work < 1 ||
    work > 5_000_000 ||
    o.edges.length > (n * (n - 1)) / 2
  )
    throw new RangeError('Invalid bounded Gaussian Ising output context');
  const dim = 2 ** n,
    workUpper = dim ** 3 + 4 * dim * dim + dim * o.edges.length;
  if (workUpper > work) throw new RangeError('Gaussian Ising output moment work bound exceeded');
  const A = boundedComplexRational(4096),
    { f, mul, sub, scale } = A,
    z = f(0n),
    one = f(1n);
  const parse = (x: Rational) =>
    A.pc({ realNumerator: x.numerator, imaginaryNumerator: 0, denominator: x.denominator }).re;
  const cmp = (a: R, b: R) => a.n * b.d - b.n * a.d,
    min = (a: R, b: R) => (cmp(a, b) <= 0n ? a : b),
    max = (a: R, b: R) => (cmp(a, b) >= 0n ? a : b);
  const div = (a: R, b: R) => {
    if (b.n <= 0n) throw new RangeError('Nonpositive Gaussian moment denominator');
    return f(a.n * b.d, a.d * b.n);
  };
  const time = parse(o.time);
  if (time.n < 0n) throw new RangeError('Negative Gaussian Ising evolution time');
  const mask = (qs: readonly number[]) => {
    let s = 0;
    for (const q of qs) {
      if (!Number.isSafeInteger(q) || q < 0 || q >= n || s & (1 << q))
        throw new RangeError('Invalid Gaussian Ising vertex census');
      s |= 1 << q;
    }
    return s;
  };
  const left = o.bipartiteLeft === undefined ? null : mask(o.bipartiteLeft);
  if (left !== null && popcount(left) * 2 !== n)
    throw new RangeError('Invalid Gaussian balanced bipartition');
  const seen = new Set<number>();
  const edges = o.edges
    .map((e) => {
      if (
        !Number.isSafeInteger(e.u) ||
        !Number.isSafeInteger(e.v) ||
        e.u < 0 ||
        e.v < 0 ||
        e.u >= n ||
        e.v >= n ||
        e.u === e.v
      )
        throw new RangeError('Invalid Gaussian Ising edge');
      const u = Math.min(e.u, e.v),
        v = Math.max(e.u, e.v),
        flip = (1 << u) | (1 << v);
      if (seen.has(flip) || (left !== null && popcount(flip & left) !== 1))
        throw new RangeError('Duplicate or within-partition Gaussian Ising edge');
      seen.add(flip);
      return { u, v, flip };
    })
    .sort((a, b) => a.u - b.u || a.v - b.v);
  function walsh(event: Event) {
    const v = new Int32Array(dim);
    if ('targetDown' in event) v[mask(event.targetDown)] = 1;
    else {
      const lo = event.minimumPairs,
        hi = event.maximumPairs;
      if (
        !Number.isSafeInteger(lo) ||
        !Number.isSafeInteger(hi) ||
        lo < 0 ||
        lo > hi ||
        hi > Math.floor(n / 2)
      )
        throw new RangeError('Invalid Gaussian Ising output event window');
      for (let s = 0; s < dim; s++) {
        const pairs = popcount(s) / 2;
        if (
          Number.isInteger(pairs) &&
          pairs >= lo &&
          pairs <= hi &&
          (left === null || popcount(s & left) === pairs)
        )
          v[s] = 1;
      }
    }
    for (let h = 1; h < dim; h *= 2)
      for (let i = 0; i < dim; i += 2 * h)
        for (let j = i; j < i + h; j++) {
          const a = v[j]!,
            b = v[j + h]!;
          v[j] = a + b;
          v[j + h] = a - b;
        }
    return v;
  }
  const fa = walsh(o.event),
    fb = walsh(o.comparisonEvent ?? o.event);
  const sameEvent = fa.every((x, i) => x === fb[i]);
  if (o.thresholdProbability !== undefined && !sameEvent)
    throw new RangeError('Threshold requires the same event in both moments');
  const cuts = new Int32Array(dim),
    counts = new Int32Array(dim);
  for (let r = 0; r < dim; r++) {
    let c = 0;
    for (let j = 0; j < edges.length; j++) if (popcount(r & edges[j]!.flip) === 1) c |= 1 << j;
    cuts[r] = c;
    counts[r] = popcount(c);
  }
  const first = (v: Int32Array) => {
    const c = Array<bigint>(edges.length + 1).fill(0n);
    for (let r = 0; r < dim; r++) c[counts[r]!]! += BigInt(v[r]!);
    return c;
  };
  const ac = first(fa),
    bc = first(fb),
    cc = Array<bigint>(4 * edges.length + 1).fill(0n);
  // x xor y = r and z xor w = s in the two probability copies. Summing
  // x and z reduces to their relative mask h; relative Gaussian phase sign
  // decides whether the shared cut contributes 0 or 4 to q's exponent.
  for (let r = 0; r < dim; r++)
    if (fa[r] !== 0)
      for (let s = 0; s < dim; s++)
        if (fb[s] !== 0) {
          const oneCut = popcount(cuts[r]! ^ cuts[s]!),
            both = cuts[r]! & cuts[s]!,
            weight = BigInt(fa[r]! * fb[s]!);
          for (let h = 0; h < dim; h++) cc[oneCut + 4 * popcount(both & ~cuts[h]!)]! += weight;
        }
  const qi = subExp(scale(mul(time, time), 2n)),
    powers: Interval[] = [{ lo: S, hi: S }];
  for (let i = 1; i < cc.length; i++) {
    const p = powers[i - 1]!;
    powers.push({ lo: (p.lo * qi.lo) / S, hi: ceil(p.hi * qi.hi, S) });
  }
  function evaluate(c: bigint[], den: bigint) {
    let lo = 0n,
      hi = 0n;
    for (let i = 0; i < c.length; i++) {
      const a = c[i]!,
        p = powers[i]!;
      lo += a * (a < 0n ? p.hi : p.lo);
      hi += a * (a < 0n ? p.lo : p.hi);
    }
    const d = den * S;
    lo = lo < 0n ? 0n : lo;
    hi = hi > d ? d : hi;
    if (lo > hi) throw new Error('Gaussian Ising characteristic polynomial enclosure inconsistent');
    return { lo: f(lo, d), hi: f(hi, d) };
  }
  const a = evaluate(ac, BigInt(dim)),
    b = evaluate(bc, BigInt(dim)),
    c = evaluate(cc, BigInt(dim) ** 3n);
  let covLo = sub(c.lo, mul(a.hi, b.hi)),
    covHi = sub(c.hi, mul(a.lo, b.lo));
  if (sameEvent) covLo = max(z, covLo);
  covHi = min(one, covHi);
  if (cmp(covLo, covHi) > 0n) throw new Error('Gaussian Ising covariance enclosure inconsistent');
  const serialize = (r: { lo: R; hi: R }) => ({ lower: ser(r.lo), upper: ser(r.hi) });
  const threshold = o.thresholdProbability === undefined ? null : parse(o.thresholdProbability);
  if (threshold !== null && (threshold.n < 0n || cmp(threshold, one) > 0n))
    throw new RangeError('Invalid Gaussian event probability threshold');
  const thresholdBound =
    threshold === null
      ? null
      : (() => {
          const gap = max(z, sub(a.lo, threshold));
          const p = c.hi.n > 0n ? min(one, div(mul(gap, gap), c.hi)) : z;
          return { threshold: ser(threshold), ensembleProbabilityAboveThresholdLower: ser(p) };
        })();
  return {
    modelDigest: createHash('sha256')
      .update(JSON.stringify({ n, left, edges: edges.map(({ u, v }) => ({ u, v })) }))
      .digest('hex'),
    time: ser(time),
    workUpper,
    eventOutcomes: fa[0],
    comparisonEventOutcomes: fb[0],
    sameEvent,
    q: serialize({ lo: f(qi.lo, S), hi: f(qi.hi, S) }),
    firstMomentPolynomial: { coefficients: ac.map(String), denominator: String(dim) },
    comparisonMomentPolynomial: { coefficients: bc.map(String), denominator: String(dim) },
    crossMomentPolynomial: {
      coefficients: cc.map(String),
      denominator: (BigInt(dim) ** 3n).toString(),
    },
    firstMoment: serialize(a),
    comparisonMoment: serialize(b),
    crossMoment: serialize(c),
    covariance: serialize({ lo: covLo, hi: covHi }),
    ...(thresholdBound === null ? {} : { thresholdBound }),
    iidRealUnitGaussianEdgesRequired: true as const,
    ensembleVerified: false as const,
    sharedRandomRealizationInTwoCopies: true as const,
    hypotheticalIdealEvolutionOnly: true as const,
    perInstanceSamplerCertified: false as const,
    hardnessClaimAllowed: false as const,
  };
}
