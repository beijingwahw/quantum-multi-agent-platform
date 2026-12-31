import type {
  GkpWeylUnequalShotPlanRequest,
  optimizeGkpWeylUnequalShotPlan,
} from './gkp-weyl-unequal-shot-plan.js';
export type GkpWeylUnequalShotPlanReport = ReturnType<typeof optimizeGkpWeylUnequalShotPlan>;
/** Independently tabulate every admissible shot count and walk the monotone
 * feasibility boundary in the opposite direction, proving minimum cost. */
export function verifyGkpWeylUnequalShotPlan(
  input: GkpWeylUnequalShotPlanRequest,
  claimed: GkpWeylUnequalShotPlanReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    S = 1000000000n,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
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
    throw new RangeError('Invalid unequal Weyl shot replay request');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  if (
    r.first.maximumShots * (2 + Math.ceil(Math.log2(r.second.maximumShots))) > r.maximumWork ||
    2 * (r.first.maximumShots + r.second.maximumShots) > r.maximumWork
  )
    return { status: 'GKP-unequal-shot-replay-work-withheld' as const, certificate: null };
  const table = (g: typeof r.first) =>
    Array.from({ length: g.maximumShots }, (_, i) => {
      const n = BigInt(i + 1),
        D = BigInt(g.radiusDenominator),
        R = BigInt(g.radiusNumerator),
        k = BigInt(r.exponentialRationalPower),
        base = 2n * k * D * D,
        sum = base + n * R * R;
      let numerator = 4n * S,
        denominator = 1n;
      for (let j = 0; j < r.exponentialRationalPower; j++) {
        numerator *= base;
        denominator *= sum;
      }
      const hoeffding = (numerator + denominator - 1n) / denominator,
        markov = (S * D * D + n * R * R - 1n) / (n * R * R);
      return [S, hoeffding, markov].reduce((a, b) => (a < b ? a : b));
    });
  const a = table(r.first),
    b = table(r.second),
    target = BigInt(r.targetJointFailureNumerator - r.calibrationFailureNumerator);
  let first = r.first.maximumShots,
    best: { first: number; second: number; cost: bigint } | null = null;
  for (let second = 1; second <= r.second.maximumShots; second++) {
    if (a[first - 1]! + b[second - 1]! > target) continue;
    while (first > 1 && a[first - 2]! + b[second - 1]! <= target) first--;
    const cost =
      BigInt(first) * BigInt(r.first.shotCost) + BigInt(second) * BigInt(r.second.shotCost);
    if (
      !best ||
      cost < best.cost ||
      (cost === best.cost &&
        (first + second < best.first + best.second ||
          (first + second === best.first + best.second && first < best.first)))
    )
      best = { first, second, cost };
  }
  if (!best) return mismatch('no feasible complete shot pair');
  const c = p.certificate,
    u = a[best.first - 1]!,
    v = b[best.second - 1]!;
  if (
    JSON.stringify([
      p.status,
      p.scope,
      c.firstShots,
      c.secondShots,
      c.totalShotCost,
      c.firstFailureNumerator,
      c.secondFailureNumerator,
      c.jointFailureNumerator,
      c.failureDenominator,
      c.completeDeclaredShotMenuOptimalityEstablished,
      c.observedEntanglementEstablished,
      c.hardwareExecuted,
    ]) !==
    JSON.stringify([
      'certified-optimal-GKP-unequal-shot-confidence-plan',
      'exact-finite-GKP-Weyl-unequal-shot-confidence-plan',
      best.first,
      best.second,
      String(best.cost),
      Number(u),
      Number(v),
      Number(u + v + BigInt(r.calibrationFailureNumerator)),
      1000000000,
      true,
      false,
      false,
    ])
  )
    return mismatch('minimum unequal shot allocation or scope differs');
  return {
    status: 'verified-optimal-GKP-unequal-shot-confidence-plan' as const,
    certificate: {
      firstShots: best.first,
      secondShots: best.second,
      totalShotCost: String(best.cost),
      hardwareExecuted: false as const,
    },
  };
}
