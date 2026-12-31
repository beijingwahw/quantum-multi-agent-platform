import {
  boundedComplexRational,
  serializeSignedRational,
  type SignedRational,
} from './bounded-complex-rational.js';
import type {
  TemporalMemoryUnequalShotPlanRequest,
  certifyTemporalMemoryUnequalShotPlan,
} from './temporal-memory-unequal-shot-plan.js';
export type TemporalMemoryUnequalShotPlanReport = ReturnType<
  typeof certifyTemporalMemoryUnequalShotPlan
>;
export interface TemporalMemoryUnequalShotPlanReplayRequest {
  readonly model: TemporalMemoryUnequalShotPlanRequest;
  readonly maximumReplayTransitions: number;
}
/** Verify the complete final weighted-cost/reciprocal frontier using
 * dense cost-index dynamic programming without intermediate dominance
 * pruning. Independently use integer Newton square roots for outward
 * confidence margins. */
export function verifyTemporalMemoryUnequalShotPlan(
  input: TemporalMemoryUnequalShotPlanReplayRequest,
  claimed: TemporalMemoryUnequalShotPlanReport,
) {
  const r = structuredClone(input),
    m = r.model,
    p = structuredClone(claimed),
    A = boundedComplexRational(m.maximumIntegerBits),
    N = 1 << m.links,
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    cmp = (a: SignedRational, b: SignedRational) => a.n * b.d - b.n * a.d;
  if (
    !safe(r.maximumReplayTransitions, 1, 50000000) ||
    !safe(m.links, 2, 4) ||
    m.settingCosts.length !== N ||
    m.settingCosts.some((x) => !safe(x, 1, 1000000)) ||
    !safe(m.maxShotsPerSetting, 1, 2000) ||
    !safe(m.maximumTransitions, 1, 10000000) ||
    (m.bilocalImperfections !== undefined && m.links !== 2)
  )
    throw new RangeError('Invalid bounded unequal shot replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    }),
    target = m.requiredObservedThirdSingularValueSquaredLower;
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
    gamma = prob(m.failureProbability);
  if (gamma.n === 0n || gamma.n === gamma.d) throw new RangeError('Invalid confidence failure');
  const maxCost = m.settingCosts.reduce((s, x) => s + x * m.maxShotsPerSetting, 0);
  if (maxCost > 500000)
    return {
      status: 'temporal-unequal-shot-replay-cost-grid-withheld' as const,
      certificate: null,
    };
  const sqrtUpper = (x: SignedRational) => {
    const S = 1n << 24n,
      z = x.n * S * S,
      q = z / x.d;
    if (q === 0n) return z === 0n ? A.f(0n) : A.f(1n, S);
    let y = 1n << BigInt(Math.ceil(q.toString(2).length / 2));
    for (;;) {
      const next = (y + q / y) / 2n;
      if (next >= y) break;
      y = next;
    }
    if (y * y * x.d < z) y++;
    return A.f(y, S);
  };
  try {
    let k = 0n,
      power = 1n;
    while (gamma.n * power < BigInt(N) * gamma.d) {
      power *= 2n;
      k++;
    }
    const q = A.add(A.f(1n), sqrtUpper(A.f(7n * k, 10n))),
      q2 = A.mul(q, q);
    let drift = A.f(0n);
    if (m.bilocalImperfections)
      drift = A.add(
        A.scale(prob(m.bilocalImperfections.leakage), 2n),
        A.scale(A.mul(sqrtUpper(A.f(2n)), prob(m.bilocalImperfections.drift)), 2n),
      );
    const margin = (h: SignedRational) => A.add(sqrtUpper(A.mul(q2, h)), drift);
    type State = { harmonic: SignedRational; shots: number[] };
    const D = Array<State | null>(maxCost + 1).fill(null);
    D[0] = { harmonic: A.f(0n), shots: [] };
    let grid = D,
      work = 0,
      costBound = 0;
    const tie = (a: State, b: State) => {
      for (let i = 0; i < a.shots.length; i++)
        if (a.shots[i] !== b.shots[i]) return a.shots[i]! - b.shots[i]!;
      return 0;
    };
    const reciprocal = Array.from({ length: m.maxShotsPerSetting }, (_, i) =>
      A.f(1n, BigInt(i + 1)),
    );
    for (const cost of m.settingCosts) {
      const next = Array<State | null>(maxCost + 1).fill(null);
      for (let old = 0; old <= costBound; old++) {
        const state = grid[old];
        if (!state) continue;
        for (const [j, h] of reciprocal.entries()) {
          if (++work > r.maximumReplayTransitions)
            return {
              status: 'temporal-unequal-shot-replay-transition-cap-withheld' as const,
              certificate: null,
            };
          const count = j + 1,
            newCost = old + count * cost,
            x = { harmonic: A.add(state.harmonic, h), shots: [...state.shots, count] },
            previous = next[newCost];
          if (
            !previous ||
            cmp(x.harmonic, previous.harmonic) < 0n ||
            (cmp(x.harmonic, previous.harmonic) === 0n && tie(x, previous) < 0)
          )
            next[newCost] = x;
        }
      }
      grid = next;
      costBound += cost * m.maxShotsPerSetting;
    }
    const frontier = [];
    let min: SignedRational | null = null,
      selected: null | {
        shotsBySetting: number[];
        totalShots: number;
        weightedCost: string;
        harmonicSum: ReturnType<typeof serializeSignedRational>;
        commonSingularValueErrorUpper: ReturnType<typeof serializeSignedRational>;
      } = null;
    for (const [cost, x] of grid.entries())
      if (x && (min === null || cmp(x.harmonic, min) < 0n)) {
        min = x.harmonic;
        const weightedCost = String(cost),
          harmonicSum = serializeSignedRational(x.harmonic),
          shotsBySetting = x.shots,
          error = margin(x.harmonic);
        frontier.push({ weightedCost, harmonicSum, shotsBySetting });
        if (selected === null && cmp(A.mul(error, error), required) < 0n)
          selected = {
            shotsBySetting,
            totalShots: x.shots.reduce((a, b) => a + b, 0),
            weightedCost,
            harmonicSum,
            commonSingularValueErrorUpper: serializeSignedRational(error),
          };
      }
    if (
      !Object.is(p.status, 'certified-temporal-memory-unequal-shot-plan') ||
      !Object.is(p.scope, 'finite-temporal-memory-weighted-unequal-shot-plan') ||
      !Number.isSafeInteger(c.transitions) ||
      c.transitions < 1 ||
      c.transitions > m.maximumTransitions ||
      JSON.stringify([
        c.selected,
        c.completeFrontier,
        c.declaredObservedSingularTargetGuaranteedByHardware,
        c.hardwareExecuted,
      ]) !== JSON.stringify([selected, frontier, false, false])
    )
      return mismatch('complete weighted harmonic frontier or finite confidence gate differs');
    return {
      status: 'verified-temporal-memory-unequal-shot-plan' as const,
      certificate: {
        selected,
        independentReplayTransitions: work,
        hardwareExecuted: false as const,
      },
    };
  } catch (e) {
    if (e instanceof RangeError && e.message.includes('integer budget exceeded'))
      return {
        status: 'temporal-unequal-shot-replay-integer-budget-exhausted' as const,
        certificate: null,
      };
    throw e;
  }
}
