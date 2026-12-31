import type { ExactProbability } from './exact-probability.js';

/** Outward lower dyadic bracket of P_p(X>=x)=alpha. Use whichever exact
 * binomial tail has fewer terms (complementing the lower tail when useful).
 * Return adjacent tail witnesses; no floating CDF or asymptotic inference. */
export function invertExactBinomialLowerBracket(
  n: number,
  x: number,
  alpha: ExactProbability,
  gridBits: number,
  maxIntegerBits: number,
  maxWork: number,
) {
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(n, 1, 2048) ||
    !safe(x, 0, n) ||
    !safe(gridBits, 8, 64) ||
    !safe(maxIntegerBits, 1, 65536) ||
    !safe(maxWork, 1, 5000000) ||
    alpha.p <= 0n ||
    alpha.p >= alpha.q
  )
    throw new RangeError('Invalid bounded exact binomial confidence bracket');
  const denominator = 1n << BigInt(gridBits);
  const useComplement = x < n - x + 1;
  const requiredWork =
    x === 0 ? 0 : (gridBits + 2) * (Math.min(x, n - x + 1) + 2) + (useComplement ? 0 : x);
  const intermediateBits =
    n * gridBits +
    Math.max(alpha.q.toString(2).length, gridBits + Math.ceil(Math.log2(n + 1)) + 2) +
    2;
  if (requiredWork > maxWork || intermediateBits > maxIntegerBits) return null;
  if (x === 0)
    return {
      lower: 0n,
      adjacentUpper: 0n,
      denominator,
      lowerTailNumerator: null,
      upperTailNumerator: null,
      tailDenominator: null,
      requiredWork,
    };
  const tailDenominator = denominator ** BigInt(n);
  let choose = 1n;
  if (!useComplement)
    for (let j = 1; j <= x; j++) choose = (choose * BigInt(n - j + 1)) / BigInt(j);
  const tail = (p: bigint) => {
    if (p === 0n) return 0n;
    if (p === denominator) return tailDenominator;
    const q = denominator - p,
      start = useComplement ? 0 : x,
      end = useComplement ? x - 1 : n;
    let term = useComplement ? q ** BigInt(n) : choose * p ** BigInt(x) * q ** BigInt(n - x),
      sum = term;
    for (let j = start; j < end; j++) {
      const product = term * BigInt(n - j) * p,
        divisor = BigInt(j + 1) * q;
      if (product % divisor !== 0n) throw new Error('Exact binomial tail recurrence invariant');
      term = product / divisor;
      sum += term;
    }
    return useComplement ? tailDenominator - sum : sum;
  };
  let lo = 0n,
    hi = denominator;
  while (hi - lo > 1n) {
    const mid = (hi + lo) / 2n;
    if (tail(mid) * alpha.q <= tailDenominator * alpha.p) lo = mid;
    else hi = mid;
  }
  const lowerTail = tail(lo),
    upperTail = tail(hi);
  if (
    lowerTail * alpha.q > tailDenominator * alpha.p ||
    upperTail * alpha.q <= tailDenominator * alpha.p
  )
    throw new Error('Exact binomial confidence bracket replay mismatch');
  return {
    lower: lo,
    adjacentUpper: hi,
    denominator,
    lowerTailNumerator: lowerTail,
    upperTailNumerator: upperTail,
    tailDenominator,
    requiredWork,
  };
}
