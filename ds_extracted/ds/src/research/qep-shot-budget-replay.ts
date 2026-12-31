import type { QepShotBudgetRequest, optimizeQepShotBudget } from './qep-shot-budget.js';
export type QepShotBudgetReport = ReturnType<typeof optimizeQepShotBudget>;
export interface QepShotBudgetReplayRequest {
  readonly budget: QepShotBudgetRequest;
  readonly maximumComparisons: number;
}
/** Independently replay the weighted-cost dyadic Hoeffding shot optimum
 * by monotonic binary search of the smallest minus count for every
 * plus count, instead of direct ceiling division. */
export function verifyQepShotBudget(
  input: QepShotBudgetReplayRequest,
  claimed: QepShotBudgetReport,
) {
  const r = structuredClone(input),
    m = r.budget,
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(r.maximumComparisons, 1, 50000000) ||
    !safe(m.parameterCount, 1, 64) ||
    !safe(m.maxShotsPerEndpoint, 1, 1000000) ||
    !safe(m.plusShotCost, 1, 1000000) ||
    !safe(m.minusShotCost, 1, 1000000) ||
    !safe(m.rounds, 1, 1024)
  )
    throw new RangeError('Invalid bounded QEP shot replay');
  const read = (x: { numerator: number; denominator: number }) => {
      if (!safe(x.numerator, 1, 1000000) || !safe(x.denominator, 1, 1000000))
        throw new RangeError('Invalid QEP probability ratio');
      return { n: BigInt(x.numerator), d: BigInt(x.denominator) };
    },
    L = read(m.probeHalfWidth),
    e = read(m.gradientTolerance),
    delta = read(m.confidenceFailure),
    g = read(m.outputGain),
    params = BigInt(m.parameterCount);
  if (delta.n >= delta.d) throw new RangeError('Confidence failure must be below one');
  let two = 1n,
    k = 0n;
  while (two * delta.n < 2n * params * delta.d) {
    two *= 2n;
    k++;
  }
  const a = 20n * L.n ** 2n * e.n ** 2n * g.d ** 2n,
    c = 7n * k * L.d ** 2n * e.d ** 2n * g.n ** 2n,
    cap = BigInt(m.maxShotsPerEndpoint),
    plusCost = BigInt(m.plusShotCost),
    minusCost = BigInt(m.minusShotCost);
  let comparisons = 0,
    best: { n: bigint; m: bigint; cost: bigint } | null = null;
  for (let n = 1n; n <= cap; n++) {
    const passes = (q: bigint) => {
      comparisons++;
      return a * n * q >= c * (n + q);
    };
    if (!passes(cap)) {
      if (comparisons > r.maximumComparisons)
        return { status: 'QEP-shot-replay-comparison-cap-withheld' as const, certificate: null };
      continue;
    }
    let lo = 1n,
      hi = cap;
    while (lo < hi) {
      const mid = (lo + hi) / 2n;
      if (passes(mid)) hi = mid;
      else lo = mid + 1n;
      if (comparisons > r.maximumComparisons)
        return { status: 'QEP-shot-replay-comparison-cap-withheld' as const, certificate: null };
    }
    if (comparisons > r.maximumComparisons)
      return { status: 'QEP-shot-replay-comparison-cap-withheld' as const, certificate: null };
    const q = lo,
      cost = n * plusCost + q * minusCost;
    if (
      best === null ||
      cost < best.cost ||
      (cost === best.cost &&
        (n + q < best.n + best.m || (n + q === best.n + best.m && n * q > best.n * best.m)))
    )
      best = { n, m: q, cost };
  }
  if (
    p.examined !== m.maxShotsPerEndpoint ||
    !Object.is(
      p.scope,
      'optimal-weighted-cost-for-declared-dyadic-hoeffding-certificate-not-minimum-physical-shots',
    )
  )
    return mismatch('shot search census or scope differs');
  if (best === null) {
    if (p.status !== 'certificate-infeasible-under-shot-cap')
      return mismatch('no certified count pair under declared cap');
    return {
      status: 'verified-QEP-shot-cap-infeasible' as const,
      certificate: { comparisons, hardwareExecuted: false as const },
    };
  }
  if (p.status !== 'certified-minimum-weighted-cost')
    return mismatch('certified count pair was omitted');
  const wire = (x: bigint, y: bigint) => {
      let a = x,
        b = y;
      while (b) {
        [a, b] = [b, a % b];
      }
      return { numerator: (x / a).toString(), denominator: (y / a).toString() };
    },
    n = best.n,
    q = best.m,
    exponent = wire(a * n * q, 10n * L.d ** 2n * e.d ** 2n * g.n ** 2n * (n + q)),
    failure = wire(2n * params, two);
  if (
    JSON.stringify([
      p.plusShots,
      p.minusShots,
      p.totalMeasuredCopies,
      p.interactionApplications,
      p.weightedShotCost,
      p.dyadicFailureUpper,
      p.hoeffdingExponentLowerTest,
      p.sharedCommutingObservables,
    ]) !==
    JSON.stringify([
      Number(n),
      Number(q),
      Number(n + q),
      Number((n + q) * BigInt(m.rounds)),
      best.cost.toString(),
      failure,
      exponent,
      m.parameterCount,
    ])
  )
    return mismatch('weighted shot optimum or confidence evidence differs');
  return {
    status: 'verified-QEP-minimum-weighted-shot-cost' as const,
    certificate: {
      plusShots: Number(n),
      minusShots: Number(q),
      weightedShotCost: best.cost.toString(),
      dyadicFailureUpper: failure,
      comparisons,
      hardwareExecuted: false as const,
    },
  };
}
