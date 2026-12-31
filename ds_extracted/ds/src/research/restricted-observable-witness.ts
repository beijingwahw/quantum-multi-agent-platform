import { exactProbability, serializeExactProbability } from './exact-probability.js';
/** The bounded restricted-family counterexample of arXiv:2612.40167v1
 * Proposition S14 and Eq. S45. The original two/three-level candidates
 * agree on all linear combinations of the three declared directions.
 * Adding a*C13+b*C23 reveals a zero spectral line of exact weight
 * b^2/(a^2+b^2) in the specified qutrit state. The corresponding two-line
 * comparator cannot produce a zero outcome at nonzero norm. */
export interface RestrictedObservableWitnessRequest {
  readonly visibleCoupling: number;
  readonly extraCoupling: number;
  readonly failureNumerator: number;
  readonly failureDenominator: number;
  readonly maxShots: number;
  readonly maxPowerBits: number;
}
export function evaluateRestrictedObservableWitness(r: RestrictedObservableWitnessRequest) {
  const {
    visibleCoupling: a,
    extraCoupling: b,
    failureNumerator: fn,
    failureDenominator: fd,
    maxShots,
    maxPowerBits,
  } = r;
  if (
    !Number.isSafeInteger(a) ||
    !Number.isSafeInteger(b) ||
    (a === 0 && b === 0) ||
    !Number.isSafeInteger(fn) ||
    !Number.isSafeInteger(fd) ||
    fn < 1 ||
    fn >= fd ||
    !Number.isSafeInteger(maxShots) ||
    maxShots < 1 ||
    maxShots > 1_000_000 ||
    !Number.isSafeInteger(maxPowerBits) ||
    maxPowerBits < 1 ||
    maxPowerBits > 1_000_000
  )
    throw new RangeError('Invalid bounded restricted-observable witness');
  const x = BigInt(a) ** 2n,
    y = BigInt(b) ** 2n,
    d = x + y;
  const zero = exactProbability(y, d, 128),
    line = exactProbability(x, 2n * d, 128),
    failure = exactProbability(BigInt(fn), BigInt(fd), 128);
  const base = {
    scope: 'ideal-declared-restricted-observable-candidates' as const,
    squaredSpectralRadius: d.toString(),
    qubitZeroWeight: { numerator: '0', denominator: '1' },
    qutritZeroWeight: serializeExactProbability(zero),
    qutritEachNonzeroLineWeight: serializeExactProbability(line),
    originalThreeDirectionCharacteristicEquality: true,
    absenceProvesTwoLevels: false,
    assumption: 'exact-spectral-readout-and-independent-preparations' as const,
  };
  if (zero.p === 0n)
    return {
      ...base,
      status: 'no-distinguishing-line' as const,
      minimumShots: null,
      verifiedThroughShots: 0,
    };
  if (zero.p === zero.q)
    return { ...base, status: 'certified' as const, minimumShots: 1, verifiedThroughShots: 1 };
  const miss = zero.q - zero.p,
    perPowerBits = zero.q.toString(2).length,
    admitted = Math.min(
      maxShots,
      Math.max(0, Math.floor((maxPowerBits - failure.q.toString(2).length) / perPowerBits)),
    );
  // An integer-power comparison avoids log-rounding ambiguities near
  // the exact threshold. Every intermediate cross product is bounded by
  // the admitted power size, and the monotone predicate supports binary search.
  const passes = (n: number) => miss ** BigInt(n) * failure.q <= zero.q ** BigInt(n) * failure.p;
  if (admitted === 0)
    return {
      ...base,
      status: 'arithmetic-budget-exceeded' as const,
      minimumShots: null,
      verifiedThroughShots: 0,
    };
  let lo = 0,
    hi = 1;
  while (hi < admitted && !passes(hi)) {
    lo = hi;
    hi = Math.min(admitted, hi * 2);
  }
  if (!passes(hi))
    return {
      ...base,
      status:
        admitted === maxShots
          ? ('shot-budget-insufficient' as const)
          : ('arithmetic-budget-exceeded' as const),
      minimumShots: null,
      verifiedThroughShots: hi,
    };
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (passes(mid)) hi = mid;
    else lo = mid;
  }
  if (!passes(hi) || passes(hi - 1)) throw new Error('Exact minimum-shot replay failed');
  return { ...base, status: 'certified' as const, minimumShots: hi, verifiedThroughShots: hi };
}
