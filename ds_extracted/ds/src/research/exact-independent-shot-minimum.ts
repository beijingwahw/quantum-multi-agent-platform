import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';
type Fraction = { readonly numerator: string; readonly denominator: string };
export interface ExactIndependentShotMinimumRequest {
  readonly perShotSuccess: Fraction;
  readonly desiredAtLeastOneSuccess: Fraction;
  readonly maximumShots: number;
  readonly maxIntegerBits: number;
  readonly maxWork: number;
}
/** Exact minimum finite independent Bernoulli shots, using adjacent integer
 * complement-tail comparisons. A restricted arithmetic budget withholds
 * rather than declaring a larger unexamined shot cap insufficient. */
export function certifyExactIndependentShotMinimum(input: ExactIndependentShotMinimumRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.maximumShots, 0, 1000000) ||
    !safe(r.maxIntegerBits, 1, 65536) ||
    !safe(r.maxWork, 1, 1000000)
  )
    throw new RangeError('Invalid bounded exact independent-shot request');
  const bits = r.maxIntegerBits,
    p = parseExactProbabilityFraction(
      r.perShotSuccess.numerator,
      r.perShotSuccess.denominator,
      bits,
    ),
    target = parseExactProbabilityFraction(
      r.desiredAtLeastOneSuccess.numerator,
      r.desiredAtLeastOneSuccess.denominator,
      bits,
    );
  const scope =
    'exact-finite-independent-bernoulli-shot-minimum-for-declared-rate-not-hardware-throughput' as const;
  const zero = serializeExactProbability(exactProbability(0n, 1n, bits)),
    one = serializeExactProbability(exactProbability(1n, 1n, bits));
  if (target.p === 0n)
    return {
      status: 'certified-minimum' as const,
      scope,
      certificate: { minimumShots: 0, successAtMinimum: zero, successAtPrevious: null, work: 0 },
    };
  if (r.maximumShots === 0 || p.p === 0n || (target.p === target.q && p.p !== p.q))
    return { status: 'no-finite-sufficient-shots-in-cap' as const, scope, certificate: null };
  if (p.p === p.q)
    return {
      status: 'certified-minimum' as const,
      scope,
      certificate: { minimumShots: 1, successAtMinimum: one, successAtPrevious: zero, work: 0 },
    };
  let work = 0;
  class Exhausted extends Error {}
  const charge = () => {
    if (work === r.maxWork) throw new Exhausted();
    work++;
  };
  const mul = (a: bigint, b: bigint) => {
    charge();
    const v = a * b;
    if (v.toString(2).length > bits) throw new RangeError('Exact shot integer bound exceeded');
    return v;
  };
  function pow(a: bigint, n: number) {
    let v = 1n;
    while (n > 0) {
      if (n % 2 === 1) v = mul(v, a);
      n = Math.floor(n / 2);
      if (n > 0) a = mul(a, a);
    }
    return v;
  }
  function evaluate(n: number) {
    const d = pow(p.q, n),
      fail = pow(p.q - p.p, n);
    return {
      numerator: d - fail,
      denominator: d,
      admitted: mul(fail, target.q) <= mul(d, target.q - target.p),
    };
  }
  const maxProbe = Math.min(
    r.maximumShots,
    Math.floor(Math.max(0, bits - target.q.toString(2).length) / p.q.toString(2).length),
  );
  if (maxProbe < 1)
    return { status: 'integer-budget-exhausted' as const, scope, certificate: null };
  try {
    let hi = 1,
      upper = evaluate(hi);
    while (!upper.admitted && hi < maxProbe) {
      hi = Math.min(maxProbe, hi * 2);
      upper = evaluate(hi);
    }
    if (!upper.admitted)
      return {
        status:
          maxProbe === r.maximumShots
            ? ('no-finite-sufficient-shots-in-cap' as const)
            : ('integer-budget-exhausted' as const),
        scope,
        certificate: null,
      };
    let lo = 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (evaluate(mid).admitted) hi = mid;
      else lo = mid + 1;
    }
    const at = evaluate(lo),
      before = evaluate(lo - 1);
    if (!at.admitted || before.admitted)
      throw new Error('Exact independent shot adjacent minimum replay mismatch');
    return {
      status: 'certified-minimum' as const,
      scope,
      certificate: {
        minimumShots: lo,
        successAtMinimum: serializeExactProbability(
          exactProbability(at.numerator, at.denominator, bits),
        ),
        successAtPrevious: serializeExactProbability(
          exactProbability(before.numerator, before.denominator, bits),
        ),
        work,
      },
    };
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'work-budget-exhausted' as const, scope, certificate: null };
    if (e instanceof RangeError && e.message.includes('Exact shot integer bound exceeded'))
      return { status: 'integer-budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
}
