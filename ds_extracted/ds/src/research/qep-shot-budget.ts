/** Joint commuting-QEP gradient confidence resource planner. Extends
 * arXiv:2612.46490v1 supplement S3 Eq. (S20) to unequal independent
 * endpoint sample counts and exact weighted-cost search. */
interface Ratio {
  readonly numerator: number;
  readonly denominator: number;
}
export interface QepShotBudgetRequest {
  readonly parameterCount: number;
  readonly probeHalfWidth: Ratio;
  readonly gradientTolerance: Ratio;
  readonly confidenceFailure: Ratio;
  readonly outputGain: Ratio;
  readonly plusShotCost: number;
  readonly minusShotCost: number;
  readonly maxShotsPerEndpoint: number;
  readonly rounds: number;
}
const bounded = (x: number, lo: number, hi: number) =>
  Number.isSafeInteger(x) && x >= lo && x <= hi;
function read(x: Ratio) {
  if (!bounded(x.numerator, 1, 1_000_000) || !bounded(x.denominator, 1, 1_000_000))
    throw new RangeError('Invalid shot ratio');
  return { n: BigInt(x.numerator), d: BigInt(x.denominator) };
}
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function wire(n: bigint, d: bigint) {
  const g = gcd(n, d);
  return { numerator: (n / g).toString(), denominator: (d / g).toString() };
}
export function optimizeQepShotBudget(r: QepShotBudgetRequest) {
  if (
    !bounded(r.parameterCount, 1, 64) ||
    !bounded(r.maxShotsPerEndpoint, 1, 1_000_000) ||
    !bounded(r.plusShotCost, 1, 1_000_000) ||
    !bounded(r.minusShotCost, 1, 1_000_000) ||
    !bounded(r.rounds, 1, 1024)
  )
    throw new RangeError('Invalid bounded QEP shots');
  const L = read(r.probeHalfWidth),
    e = read(r.gradientTolerance),
    delta = read(r.confidenceFailure),
    g = read(r.outputGain);
  if (delta.n >= delta.d) throw new RangeError('Confidence failure must be below one');
  const p = BigInt(r.parameterCount);
  let k = 0n;
  while (delta.n << k < 2n * p * delta.d) k++;
  // Hoeffding joint endpoint exponent = A*n*m/(n+m),
  // A=2 lambda² epsilon² / gain².
  // ln 2 < 7/10 (the first four terms of exp(0.7) already exceed 2).
  // Require exponent >= k*7/10 exactly, so 2p * 2^-k <= delta.
  const A = 20n * L.n ** 2n * e.n ** 2n * g.d ** 2n,
    C = 7n * k * L.d ** 2n * e.d ** 2n * g.n ** 2n;
  const cap = BigInt(r.maxShotsPerEndpoint),
    plusCost = BigInt(r.plusShotCost),
    minusCost = BigInt(r.minusShotCost);
  let best: { n: bigint; m: bigint; cost: bigint } | null = null,
    examined = 0;
  for (let n = 1n; n <= cap; n++) {
    examined++;
    const denominator = A * n - C;
    if (denominator <= 0n) continue;
    const m = (C * n + denominator - 1n) / denominator;
    if (m < 1n || m > cap) continue;
    const cost = n * plusCost + m * minusCost;
    if (
      best === null ||
      cost < best.cost ||
      (cost === best.cost &&
        (n + m < best.n + best.m || (n + m === best.n + best.m && n * m > best.n * best.m)))
    )
      best = { n, m, cost };
  }
  const scope =
    'optimal-weighted-cost-for-declared-dyadic-hoeffding-certificate-not-minimum-physical-shots' as const;
  if (best === null)
    return { status: 'certificate-infeasible-under-shot-cap' as const, examined, scope };
  const { n, m, cost } = best;
  if (A * n * m < C * (n + m)) throw new Error('Shot certificate replay failed');
  return {
    status: 'certified-minimum-weighted-cost' as const,
    examined,
    scope,
    plusShots: Number(n),
    minusShots: Number(m),
    totalMeasuredCopies: Number(n + m),
    interactionApplications: Number((n + m) * BigInt(r.rounds)),
    weightedShotCost: cost.toString(),
    dyadicFailureUpper: wire(2n * p, 1n << k),
    hoeffdingExponentLowerTest: wire(A * n * m, 10n * L.d ** 2n * e.d ** 2n * g.n ** 2n * (n + m)),
    sharedCommutingObservables: r.parameterCount,
  };
}
