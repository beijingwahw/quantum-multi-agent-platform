import { createHash } from 'node:crypto';
/** Finite constructive fixed-input entropy recombination from
 * arXiv:2510.08537v4 Proposition 10 and proof (disjoint overlap averaging).
 * Exact interval comparisons validate supplied scalar evidence, not a
 * universal quantum SDPI constant. */
export interface EntropyRational {
  readonly numerator: number;
  readonly denominator: number;
}
export interface EntropyInterval {
  readonly lower: EntropyRational;
  readonly upper: EntropyRational;
}
export interface FixedEntropyRecombinationRequest {
  readonly contextId: string;
  readonly blockProduction: readonly EntropyInterval[];
  /** Exactly one declared interval for each 0<=start<=end<block count. */
  readonly relativeEntropy: ReadonlyArray<{
    readonly start: number;
    readonly end: number;
    readonly value: EntropyInterval;
  }>;
  readonly lambda0: EntropyRational;
  readonly beta: EntropyRational;
  readonly maxRationalBits: number;
}
type F = { n: bigint; d: bigint };
type R = readonly [F, F];
const Z: F = { n: 0n, d: 1n };
const abs = (a: bigint) => (a < 0n ? -a : a);
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  b = abs(b);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
const min = (a: F, b: F) => (cmp(a, b) <= 0n ? a : b);
const s = (a: F) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
interface Pair {
  start: number;
  end: number;
  weight: F;
}
interface Witness {
  rate: F;
  pairs: Pair[];
}
export function certifyFixedEntropyRecombination(r: FixedEntropyRecombinationRequest) {
  const n = r.blockProduction.length,
    bits = r.maxRationalBits;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !isArray(r.blockProduction) ||
    n < 1 ||
    n > 24 ||
    !isArray(r.relativeEntropy) ||
    r.relativeEntropy.length !== (n * (n + 1)) / 2 ||
    !Number.isSafeInteger(bits) ||
    bits < 16 ||
    bits > 65536
  )
    throw new RangeError('Invalid bounded entropy recombination model');
  function f(num: bigint, den = 1n): F {
    if (den <= 0n || num < 0n) throw new RangeError('Invalid nonnegative entropy rational');
    const g = gcd(num, den);
    const a = { n: num / g, d: den / g };
    if (a.n.toString(2).length > bits || a.d.toString(2).length > bits)
      throw new RangeError('Entropy rational budget exceeded');
    return a;
  }
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d);
  const sub = (a: F, b: F) => f(a.n * b.d - b.n * a.d, a.d * b.d);
  const mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
  const parse = (p: EntropyRational) => {
    const raw: unknown = p;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(p.numerator) ||
      !Number.isSafeInteger(p.denominator)
    )
      throw new RangeError('Invalid entropy rational');
    return f(BigInt(p.numerator), BigInt(p.denominator));
  };
  const interval = (r: EntropyInterval): R => {
    const raw: unknown = r;
    if (raw === null || typeof raw !== 'object') throw new RangeError('Missing entropy interval');
    const lo = parse(r.lower),
      hi = parse(r.upper);
    if (cmp(lo, hi) > 0n) throw new RangeError('Reversed entropy interval');
    return [lo, hi];
  };
  const prod = Array.from(r.blockProduction, interval),
    lambda = parse(r.lambda0),
    beta = parse(r.beta);
  if (beta.n >= beta.d || lambda.n > lambda.d) throw new RangeError('Invalid lambda or beta');
  const key = (a: number, b: number) => a * n + b;
  const entropy = new Map<number, R>();
  for (const x of r.relativeEntropy) {
    const raw: unknown = x;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(x.start) ||
      !Number.isSafeInteger(x.end) ||
      x.start < 0 ||
      x.end < x.start ||
      x.end >= n ||
      entropy.has(key(x.start, x.end))
    )
      throw new RangeError('Duplicated or malformed entropy interval evidence');
    entropy.set(key(x.start, x.end), interval(x.value));
  }
  const prefix = [Z];
  for (const p of prod) prefix.push(add(prefix.at(-1)!, p[0]));
  const F = (a: number, b: number) => entropy.get(key(a, b))!;
  const D = (a: number, b: number) => sub(prefix[b + 1]!, prefix[a]!);
  const results = new Map<number, Witness>();
  const audit = [];
  let considered = 0,
    verified = 0;
  for (let len = 1; len <= n; len++)
    for (let a = 0; a + len <= n; a++) {
      const b = a + len - 1;
      if (len <= 2) {
        const pass = cmp(D(a, b), mul(lambda, F(a, b)[1])) >= 0;
        if (pass) results.set(key(a, b), { rate: lambda, pairs: [] });
        audit.push({ start: a, end: b, rate: pass ? s(lambda) : null, pairs: [], base: pass });
        continue;
      }
      // Pair overlap is [i,j] wholly inside (a,b). Left/right children are proper.
      const pairs: Pair[][] = Array.from({ length: len }, () => []);
      for (let i = a + 1; i < b; i++)
        for (let j = i; j < b; j++) {
          const L = results.get(key(a, j)),
            R = results.get(key(i, b));
          considered++;
          if (L === undefined || R === undefined) continue;
          const t = BigInt(j - i + 1),
            factor = f(beta.d * t - beta.n, beta.d * t);
          if (cmp(mul(factor, F(a, b)[1]), add(F(a, j)[0], F(i, b)[0])) > 0n) continue;
          verified++;
          pairs[j - a]!.push({ start: i, end: j, weight: mul(factor, min(L.rate, R.rate)) });
        }
      // Weighted interval DP by cardinality: disjoint overlap sets at most len-2.
      const dp: Array<Array<{ sum: F; pairs: Pair[] } | null>> = Array.from({ length: len }, () =>
        Array<{ sum: F; pairs: Pair[] } | null>(len).fill(null),
      );
      dp[0]![0] = { sum: Z, pairs: [] };
      let best: Witness | null = null;
      for (let j = 1; j < len - 1; j++) {
        for (let count = 0; count < len - 1; count++) {
          let v = dp[j - 1]![count] ?? null;
          if (count > 0)
            for (const p of pairs[j]!) {
              const prev = dp[p.start - a - 1]![count - 1];
              if (prev === null || prev === undefined) continue;
              const sum = add(prev.sum, p.weight);
              if (v === null || cmp(sum, v.sum) > 0n) v = { sum, pairs: [...prev.pairs, p] };
            }
          dp[j]![count] = v;
          if (v !== null && count > 0) {
            const q = f(v.sum.n, v.sum.d * BigInt(count + 1));
            if (best === null || cmp(q, best.rate) > 0n) best = { rate: q, pairs: v.pairs };
          }
        }
      }
      if (best !== null) results.set(key(a, b), best);
      audit.push({
        start: a,
        end: b,
        rate: best === null ? null : s(best.rate),
        pairs:
          best?.pairs.map((p) => ({
            overlapStart: p.start,
            overlapEnd: p.end,
            weight: s(p.weight),
          })) ?? [],
        base: false,
      });
    }
  const root = results.get(key(0, n - 1));
  if (root !== undefined && cmp(D(0, n - 1), mul(root.rate, F(0, n - 1)[1])) < 0n)
    throw new Error('Entropy recombination replay contradicts admitted root');
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId: r.contextId,
          production: prod.map((p) => p.map(s)),
          entropy: [...entropy].sort((a, b) => a[0] - b[0]).map(([k, v]) => [k, v.map(s)]),
          lambda: s(lambda),
          beta: s(beta),
        }),
      )
      .digest('hex'),
    blocks: n,
    consideredMerges: considered,
    verifiedMerges: verified,
    rootRateLowerBound: root === undefined ? null : s(root.rate),
    status: root === undefined ? ('not-certified' as const) : ('fixed-input-certified' as const),
    intervalWitnesses: audit,
    scope: 'declared-fixed-input-entropy-intervals' as const,
  };
}
