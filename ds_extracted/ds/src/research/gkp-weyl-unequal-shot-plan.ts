export interface GkpWeylUnequalShotPlanRequest {
  readonly first: {
    readonly radiusNumerator: number;
    readonly radiusDenominator: number;
    readonly shotCost: number;
    readonly maximumShots: number;
  };
  readonly second: {
    readonly radiusNumerator: number;
    readonly radiusDenominator: number;
    readonly shotCost: number;
    readonly maximumShots: number;
  };
  readonly calibrationFailureNumerator: number;
  readonly targetJointFailureNumerator: number;
  readonly exponentialRationalPower: number;
  readonly maximumWork: number;
}
/** Prospective minimum-cost unequal two-setting shot allocation on the
 * same outward 1e-9 failure grid, under fixed declared radii. No observed
 * witness or entanglement certification is implied by planning. */
export function optimizeGkpWeylUnequalShotPlan(input: GkpWeylUnequalShotPlanRequest) {
  const r = structuredClone(input),
    scope = 'exact-finite-GKP-Weyl-unequal-shot-confidence-plan' as const,
    S = 1000000000n,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.calibrationFailureNumerator, 0, 1e9) ||
    !safe(r.targetJointFailureNumerator, 1, 1e9) ||
    !safe(r.exponentialRationalPower, 1, 64) ||
    !safe(r.maximumWork, 1, 2000000) ||
    [r.first, r.second].some(
      (x) =>
        !safe(x.radiusNumerator, 1, 1e9) ||
        !safe(x.radiusDenominator, x.radiusNumerator, 1e9) ||
        !safe(x.shotCost, 1, 1000000) ||
        !safe(x.maximumShots, 1, 100000),
    )
  )
    throw new RangeError('Invalid finite unequal Weyl shot plan');
  if (r.first.maximumShots * (2 + Math.ceil(Math.log2(r.second.maximumShots))) > r.maximumWork)
    return { status: 'GKP-unequal-shot-work-withheld' as const, scope, certificate: null };
  const target = BigInt(r.targetJointFailureNumerator - r.calibrationFailureNumerator),
    k = BigInt(r.exponentialRationalPower),
    min = (a: bigint, b: bigint) => (a < b ? a : b);
  let work = 0;
  const failure = (g: typeof r.first, n: number) => {
    work++;
    const D = BigInt(g.radiusDenominator),
      R = BigInt(g.radiusNumerator),
      N = BigInt(n),
      markov = (S * D * D + N * R * R - 1n) / (N * R * R),
      a = 2n * k * D * D,
      b = a + N * R * R,
      den = b ** k,
      hoeffding = (4n * S * a ** k + den - 1n) / den;
    return min(S, min(markov, hoeffding));
  };
  let best: {
    firstShots: number;
    secondShots: number;
    cost: bigint;
    firstFailure: bigint;
    secondFailure: bigint;
  } | null = null;
  for (let n = 1; n <= r.first.maximumShots; n++) {
    const a = failure(r.first, n),
      left = target - a;
    if (left < 0n) continue;
    let lo = 0,
      hi = r.second.maximumShots;
    if (failure(r.second, hi) > left) continue;
    while (hi - lo > 1) {
      const mid = lo + Math.floor((hi - lo) / 2);
      if (failure(r.second, mid) <= left) hi = mid;
      else lo = mid;
    }
    const b = failure(r.second, hi),
      cost = BigInt(n) * BigInt(r.first.shotCost) + BigInt(hi) * BigInt(r.second.shotCost);
    if (
      !best ||
      cost < best.cost ||
      (cost === best.cost &&
        (n + hi < best.firstShots + best.secondShots ||
          (n + hi === best.firstShots + best.secondShots && n < best.firstShots)))
    )
      best = { firstShots: n, secondShots: hi, cost, firstFailure: a, secondFailure: b };
    if (work > r.maximumWork)
      return { status: 'GKP-unequal-shot-work-withheld' as const, scope, certificate: null };
  }
  if (work > r.maximumWork)
    return { status: 'GKP-unequal-shot-work-withheld' as const, scope, certificate: null };
  if (!best)
    return { status: 'GKP-unequal-shot-plan-infeasible' as const, scope, certificate: null };
  return {
    status: 'certified-optimal-GKP-unequal-shot-confidence-plan' as const,
    scope,
    certificate: {
      firstShots: best.firstShots,
      secondShots: best.secondShots,
      totalShotCost: String(best.cost),
      firstFailureNumerator: Number(best.firstFailure),
      secondFailureNumerator: Number(best.secondFailure),
      jointFailureNumerator: Number(
        best.firstFailure + best.secondFailure + BigInt(r.calibrationFailureNumerator),
      ),
      failureDenominator: 1000000000,
      completeDeclaredShotMenuOptimalityEstablished: true as const,
      observedEntanglementEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
