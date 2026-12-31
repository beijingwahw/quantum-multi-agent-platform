import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type { TemporalMemoryRankShotPlanRequest } from './temporal-memory-rank.js';
export interface TemporalMemoryUnequalShotPlanRequest extends Omit<
  TemporalMemoryRankShotPlanRequest,
  'maxShotsPerSetting'
> {
  readonly settingCosts: readonly number[];
  readonly maxShotsPerSetting: number;
  readonly maximumTransitions: number;
  readonly maximumIntegerBits: number;
}
interface State {
  readonly cost: bigint;
  readonly harmonic: SignedRational;
  readonly shots: readonly number[];
}
/** Optimize weighted setting-specific shot counts for the declared
 * outward-rounded temporal rank confidence bound. Exact Pareto dynamic
 * programming minimizes cost and reciprocal-shot sum. The singular
 * target is a required observed value, not a promise of measurement. */
export function certifyTemporalMemoryUnequalShotPlan(input: TemporalMemoryUnequalShotPlanRequest) {
  const r = structuredClone(input),
    scope = 'finite-temporal-memory-weighted-unequal-shot-plan' as const,
    A = boundedComplexRational(r.maximumIntegerBits),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    N = 1 << r.links,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
  if (
    !safe(r.links, 2, 4) ||
    r.settingCosts.length !== N ||
    r.settingCosts.some((x) => !safe(x, 1, 1000000)) ||
    !safe(r.maxShotsPerSetting, 1, 2000) ||
    !safe(r.maximumTransitions, 1, 10000000) ||
    (r.bilocalImperfections !== undefined && r.links !== 2)
  )
    throw new RangeError('Invalid bounded unequal temporal shot plan');
  const target = r.requiredObservedThirdSingularValueSquaredLower;
  if (
    !/^[1-9][0-9]*$/.test(target.numerator) ||
    !/^[1-9][0-9]*$/.test(target.denominator) ||
    target.numerator.length > 128 ||
    target.denominator.length > 128
  )
    throw new RangeError('Invalid singular target');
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
  const sqrtUpper = (v: SignedRational) => {
    const S = 1n << 24n,
      z = v.n * S * S;
    if (z === 0n) return A.f(0n);
    let lo = 0n,
      hi = 1n;
    while (hi * hi * v.d < z) hi *= 2n;
    while (hi - lo > 1n) {
      const mid = (hi + lo) / 2n;
      if (mid * mid * v.d < z) lo = mid;
      else hi = mid;
    }
    return A.f(hi, S);
  };
  try {
    let k = 0n;
    while (gamma.n << k < BigInt(N) * gamma.d) k++;
    const q = A.add(A.f(1n), sqrtUpper(A.f(7n * k, 10n))),
      q2 = A.mul(q, q);
    let drift = A.f(0n);
    if (r.bilocalImperfections)
      drift = A.add(
        A.scale(prob(r.bilocalImperfections.leakage), 2n),
        A.scale(A.mul(sqrtUpper(A.f(2n)), prob(r.bilocalImperfections.drift)), 2n),
      );
    const margin = (h: SignedRational) => A.add(sqrtUpper(A.mul(q2, h)), drift),
      qualifies = (h: SignedRational) => {
        const x = margin(h);
        return cmp(A.mul(x, x), required) < 0;
      };
    const choose = (x: State, y: State) => {
      const c = cmp(x.harmonic, y.harmonic);
      if (c !== 0n) return c < 0n ? -1 : 1;
      for (let i = 0; i < x.shots.length; i++)
        if (x.shots[i] !== y.shots[i]) return x.shots[i]! - y.shots[i]!;
      return 0;
    };
    let frontier: State[] = [{ cost: 0n, harmonic: A.f(0n), shots: [] }],
      transitions = 0;
    const reciprocal = Array.from({ length: r.maxShotsPerSetting }, (_, i) =>
      A.f(1n, BigInt(i + 1)),
    );
    for (const cost of r.settingCosts) {
      const byCost = new Map<bigint, State>();
      for (const state of frontier)
        for (const [i, h] of reciprocal.entries()) {
          if (++transitions > r.maximumTransitions)
            return {
              status: 'temporal-unequal-shot-transition-cap-withheld' as const,
              scope,
              certificate: null,
            };
          const x = {
              cost: state.cost + BigInt(cost) * BigInt(i + 1),
              harmonic: A.add(state.harmonic, h),
              shots: [...state.shots, i + 1],
            },
            old = byCost.get(x.cost);
          if (old === undefined || choose(x, old) < 0) byCost.set(x.cost, x);
        }
      const ordered = [...byCost.values()].sort((a, b) =>
        a.cost < b.cost ? -1 : a.cost > b.cost ? 1 : 0,
      );
      frontier = [];
      let min: SignedRational | null = null;
      for (const x of ordered)
        if (min === null || cmp(x.harmonic, min) < 0n) {
          frontier.push(x);
          min = x.harmonic;
        }
    }
    const best = frontier.find((x) => qualifies(x.harmonic)) ?? null;
    return {
      status: 'certified-temporal-memory-unequal-shot-plan' as const,
      scope,
      certificate: {
        selected: best
          ? {
              shotsBySetting: best.shots,
              totalShots: best.shots.reduce((a, b) => a + b, 0),
              weightedCost: best.cost.toString(),
              harmonicSum: serializeSignedRational(best.harmonic),
              commonSingularValueErrorUpper: serializeSignedRational(margin(best.harmonic)),
            }
          : null,
        completeFrontier: frontier.map((x) => ({
          weightedCost: x.cost.toString(),
          harmonicSum: serializeSignedRational(x.harmonic),
          shotsBySetting: x.shots,
        })),
        transitions,
        declaredObservedSingularTargetGuaranteedByHardware: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'temporal-unequal-shot-integer-budget-exhausted' as const,
        scope,
        certificate: null,
      };
    throw e;
  }
}
