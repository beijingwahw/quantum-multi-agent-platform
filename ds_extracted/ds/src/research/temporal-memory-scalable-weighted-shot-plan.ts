import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type { TemporalMemoryRankShotPlanRequest } from './temporal-memory-rank.js';
export interface TemporalMemoryScalableWeightedShotPlanRequest extends Omit<
  TemporalMemoryRankShotPlanRequest,
  'maxShotsPerSetting'
> {
  readonly settingCosts: readonly number[];
  readonly maxShotsPerSetting: number;
  readonly maximumBinarySteps: number;
  readonly maximumIntegerBits: number;
}
/** Scalable feasible weighted-shot allocation with an explicit continuous
 * Cauchy-Schwarz cost lower bound. Binary search a capped inverse-root
 * cost ray; exact outward confidence margin decides feasibility. This
 * gives bounded suboptimality evidence, not a global integer optimum. */
export function certifyTemporalMemoryScalableWeightedShotPlan(
  input: TemporalMemoryScalableWeightedShotPlanRequest,
) {
  const r = structuredClone(input),
    scope = 'temporal-memory-scalable-weighted-shot-cost-bracket' as const,
    A = boundedComplexRational(r.maximumIntegerBits),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    N = 1 << r.links,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d,
    div = (a: SignedRational, b: SignedRational) => A.f(a.n * b.d, a.d * b.n);
  if (
    !safe(r.links, 2, 4) ||
    r.settingCosts.length !== N ||
    r.settingCosts.some((x) => !safe(x, 1, 1000000)) ||
    !safe(r.maxShotsPerSetting, 1, 1000000000) ||
    !safe(r.maximumBinarySteps, 1, 128) ||
    (r.bilocalImperfections !== undefined && r.links !== 2)
  )
    throw new RangeError('Invalid scalable temporal shot plan');
  const target = r.requiredObservedThirdSingularValueSquaredLower;
  if (
    !/^[1-9][0-9]*$/.test(target.numerator) ||
    !/^[1-9][0-9]*$/.test(target.denominator) ||
    target.numerator.length > 128 ||
    target.denominator.length > 128
  )
    throw new RangeError('Invalid temporal singular target');
  const required = A.f(BigInt(target.numerator), BigInt(target.denominator));
  if (3n * required.n > BigInt(N) * required.d)
    throw new RangeError('Singular target exceeds data trace limit');
  const prob = (x: { numerator: number; denominator: number }) => {
      if (
        !safe(x.numerator, 0, 1000000000) ||
        !safe(x.denominator, 1, 1000000000) ||
        x.numerator > x.denominator
      )
        throw new RangeError('Invalid temporal probability');
      return A.f(BigInt(x.numerator), BigInt(x.denominator));
    },
    gamma = prob(r.failureProbability);
  if (gamma.n === 0n || gamma.n === gamma.d) throw new RangeError('Invalid confidence failure');
  const roots = (x: SignedRational) => {
    const S = 1n << 24n,
      z = x.n * S * S;
    let lo = 0n,
      hi = 1n;
    while (hi * hi * x.d <= z) hi *= 2n;
    while (hi - lo > 1n) {
      const mid = (lo + hi) / 2n;
      if (mid * mid * x.d <= z) lo = mid;
      else hi = mid;
    }
    return { lower: A.f(lo, S), upper: A.f(lo * lo * x.d === z ? lo : lo + 1n, S) };
  };
  try {
    let k = 0n;
    while (gamma.n << k < BigInt(N) * gamma.d) k++;
    const q = A.add(A.f(1n), roots(A.f(7n * k, 10n)).upper),
      q2 = A.mul(q, q),
      cap = BigInt(r.maxShotsPerSetting);
    let drift = A.f(0n);
    if (r.bilocalImperfections)
      drift = A.add(
        A.scale(prob(r.bilocalImperfections.leakage), 2n),
        A.scale(A.mul(roots(A.f(2n)).upper, prob(r.bilocalImperfections.drift)), 2n),
      );
    const upperRoots = r.settingCosts.map((x) => roots(A.f(BigInt(x))).upper),
      lowerRootSum = r.settingCosts.reduce(
        (s, x) => A.add(s, roots(A.f(BigInt(x))).lower),
        A.f(0n),
      ),
      evaluate = (shots: readonly bigint[]) => {
        const h = shots.reduce((s, x) => A.add(s, A.f(1n, x)), A.f(0n)),
          margin = A.add(roots(A.mul(q2, h)).upper, drift);
        return { h, margin, qualifies: cmp(A.mul(margin, margin), required) < 0n };
      },
      saturated = evaluate(Array<bigint>(N).fill(cap));
    if (!saturated.qualifies)
      return {
        status: 'certified-temporal-scalable-shot-cap-infeasible' as const,
        scope,
        certificate: {
          allSettingsAtCapErrorUpper: serializeSignedRational(saturated.margin),
          hardwareExecuted: false as const,
        },
      };
    const slack = A.sub(roots(required).upper, drift);
    if (slack.n <= 0n) throw new Error('Scalable temporal margin invariant');
    const reciprocalUpper = div(A.mul(slack, slack), q2),
      costLower = div(A.mul(lowerRootSum, lowerRootSum), reciprocalUpper),
      integerLower = costLower.n / costLower.d + 1n;
    const shotRay = (scale: bigint) =>
      upperRoots.map((q) => {
        const x = (scale * q.d + q.n - 1n) / q.n;
        return x < 1n ? 1n : x > cap ? cap : x;
      });
    let lo = -1n,
      hi =
        cap *
        upperRoots.reduce((best, x) => {
          const ceiling = (x.n + x.d - 1n) / x.d;
          return ceiling > best ? ceiling : best;
        }, 1n),
      steps = 0;
    while (hi - lo > 1n) {
      if (++steps > r.maximumBinarySteps)
        return {
          status: 'temporal-scalable-shot-search-cap-withheld' as const,
          scope,
          certificate: null,
        };
      const mid = (lo + hi) / 2n;
      if (evaluate(shotRay(mid)).qualifies) hi = mid;
      else lo = mid;
    }
    const selected = shotRay(hi),
      result = evaluate(selected),
      cost = selected.reduce((s, x, i) => s + x * BigInt(r.settingCosts[i]!), 0n);
    if (!result.qualifies || cost < integerLower)
      throw new Error('Scalable weighted shot bracket invariant');
    return {
      status: 'certified-temporal-scalable-weighted-shot-bracket' as const,
      scope,
      certificate: {
        shotsBySetting: selected.map(String),
        selectedWeightedCost: cost.toString(),
        continuousDerivedIntegerCostLower: integerLower.toString(),
        certifiedWeightedCostRatioUpper: serializeSignedRational(A.f(cost, integerLower)),
        harmonicSum: serializeSignedRational(result.h),
        commonSingularValueErrorUpper: serializeSignedRational(result.margin),
        minimumFeasibleRayScale: hi.toString(),
        binarySteps: steps,
        globalIntegerOptimumEstablished: false as const,
        futureObservedSingularTargetGuaranteed: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'temporal-scalable-shot-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
