import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  TemporalMemoryScalableWeightedShotPlanRequest,
  certifyTemporalMemoryScalableWeightedShotPlan,
} from './temporal-memory-scalable-weighted-shot-plan.js';
export type TemporalMemoryScalableWeightedShotPlanReport = ReturnType<
  typeof certifyTemporalMemoryScalableWeightedShotPlan
>;
/** Independently validate feasible ray and predecessor boundary, exact
 * Cauchy-Schwarz lower cost, and outward confidence margin using
 * integer Newton roots. Saturated cap failure is separately verified. */
export function verifyTemporalMemoryScalableWeightedShotPlan(
  input: TemporalMemoryScalableWeightedShotPlanRequest,
  claimed: TemporalMemoryScalableWeightedShotPlanReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    A = boundedComplexRational(r.maximumIntegerBits),
    N = 1 << r.links,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d,
    div = (a: SignedRational, b: SignedRational) => A.f(a.n * b.d, a.d * b.n),
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(r.links, 2, 4) ||
    r.settingCosts.length !== N ||
    r.settingCosts.some((x) => !safe(x, 1, 1000000)) ||
    !safe(r.maxShotsPerSetting, 1, 1000000000) ||
    !safe(r.maximumBinarySteps, 1, 128) ||
    (r.bilocalImperfections !== undefined && r.links !== 2)
  )
    throw new RangeError('Invalid scalable temporal shot replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const target = r.requiredObservedThirdSingularValueSquaredLower;
  if (
    !/^[1-9][0-9]*$/.test(target.numerator) ||
    !/^[1-9][0-9]*$/.test(target.denominator) ||
    target.numerator.length > 128 ||
    target.denominator.length > 128
  )
    throw new RangeError('Invalid temporal target');
  const required = A.f(BigInt(target.numerator), BigInt(target.denominator));
  if (3n * required.n > BigInt(N) * required.d)
    throw new RangeError('Invalid normalized trace target');
  const prob = (x: { numerator: number; denominator: number }) => {
      if (
        !safe(x.numerator, 0, 1000000000) ||
        !safe(x.denominator, 1, 1000000000) ||
        x.numerator > x.denominator
      )
        throw new RangeError('Invalid probability');
      return A.f(BigInt(x.numerator), BigInt(x.denominator));
    },
    gamma = prob(r.failureProbability);
  if (gamma.n === 0n || gamma.n === gamma.d) throw new RangeError('Invalid confidence');
  const roots = (x: SignedRational) => {
    const S = 1n << 24n,
      z = x.n * S * S,
      q = z / x.d;
    let a = q === 0n ? 0n : 1n << BigInt(Math.ceil(q.toString(2).length / 2));
    if (a > 0n)
      for (;;) {
        const b = (a + q / a) / 2n;
        if (b >= a) break;
        a = b;
      }
    return { lower: A.f(a, S), upper: A.f(a * a * x.d === z ? a : a + 1n, S) };
  };
  try {
    let k = 0n,
      power = 1n;
    while (gamma.n * power < BigInt(N) * gamma.d) {
      power *= 2n;
      k++;
    }
    const q = A.add(A.f(1n), roots(A.f(7n * k, 10n)).upper),
      q2 = A.mul(q, q),
      cap = BigInt(r.maxShotsPerSetting);
    let drift = A.f(0n);
    if (r.bilocalImperfections)
      drift = A.add(
        A.scale(prob(r.bilocalImperfections.leakage), 2n),
        A.scale(A.mul(roots(A.f(2n)).upper, prob(r.bilocalImperfections.drift)), 2n),
      );
    const evaluate = (shots: readonly bigint[]) => {
        const harmonic = shots.reduce((a, b) => A.add(a, A.f(1n, b)), A.f(0n)),
          margin = A.add(roots(A.mul(q2, harmonic)).upper, drift);
        return { harmonic, margin, qualifies: cmp(A.mul(margin, margin), required) < 0n };
      },
      saturated = evaluate(Array<bigint>(N).fill(cap));
    if (!Object.is(p.scope, 'temporal-memory-scalable-weighted-shot-cost-bracket'))
      return mismatch('scalable shot scope differs');
    if (p.status === 'certified-temporal-scalable-shot-cap-infeasible') {
      if (
        saturated.qualifies ||
        JSON.stringify(p.certificate.allSettingsAtCapErrorUpper) !==
          JSON.stringify(serializeSignedRational(saturated.margin)) ||
        !Object.is(p.certificate.hardwareExecuted, false)
      )
        return mismatch('saturated cap failure differs');
      return {
        status: 'verified-temporal-scalable-shot-cap-infeasible' as const,
        certificate: { hardwareExecuted: false as const },
      };
    }
    if (
      !Object.is(p.status, 'certified-temporal-scalable-weighted-shot-bracket') ||
      !saturated.qualifies
    )
      return mismatch('scalable feasible status differs');
    const c = p.certificate;
    if (
      !/^(0|[1-9][0-9]*)$/.test(c.minimumFeasibleRayScale) ||
      c.minimumFeasibleRayScale.length > 20 ||
      !safe(c.binarySteps, 1, r.maximumBinarySteps)
    )
      return mismatch('ray scale or search cap differs');
    const scale = BigInt(c.minimumFeasibleRayScale),
      axis = r.settingCosts.map((x) => roots(A.f(BigInt(x)))),
      ray = (lambda: bigint) =>
        axis.map((q) => {
          const raw = (lambda * q.upper.d + q.upper.n - 1n) / q.upper.n;
          return raw < 1n ? 1n : raw > cap ? cap : raw;
        }),
      shots = ray(scale),
      result = evaluate(shots);
    if (!result.qualifies || (scale > 0n && evaluate(ray(scale - 1n)).qualifies))
      return mismatch('ray feasibility or minimal scale boundary differs');
    const slack = A.sub(roots(required).upper, drift);
    if (slack.n <= 0n) return mismatch('continuous lower cost slack invalid');
    const hUpper = div(A.mul(slack, slack), q2),
      rootSum = axis.reduce((s, x) => A.add(s, x.lower), A.f(0n)),
      costBound = div(A.mul(rootSum, rootSum), hUpper),
      integerLower = costBound.n / costBound.d + 1n,
      cost = shots.reduce((s, x, i) => s + x * BigInt(r.settingCosts[i]!), 0n);
    if (
      cost < integerLower ||
      JSON.stringify([
        c.shotsBySetting,
        c.selectedWeightedCost,
        c.continuousDerivedIntegerCostLower,
        c.certifiedWeightedCostRatioUpper,
        c.harmonicSum,
        c.commonSingularValueErrorUpper,
        c.globalIntegerOptimumEstablished,
        c.futureObservedSingularTargetGuaranteed,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          shots.map(String),
          cost.toString(),
          integerLower.toString(),
          serializeSignedRational(A.f(cost, integerLower)),
          serializeSignedRational(result.harmonic),
          serializeSignedRational(result.margin),
          false,
          false,
          false,
        ])
    )
      return mismatch('cost lower/upper bracket or shot margin differs');
    return {
      status: 'verified-temporal-scalable-weighted-shot-bracket' as const,
      certificate: {
        shotsBySetting: shots.map(String),
        selectedWeightedCost: cost.toString(),
        continuousDerivedIntegerCostLower: integerLower.toString(),
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'temporal-scalable-shot-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
