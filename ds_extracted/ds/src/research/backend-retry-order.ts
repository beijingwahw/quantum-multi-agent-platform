import {
  selectBackendRetryPortfolio,
  type BackendRetryPortfolioRequest,
} from './backend-retry-portfolio.js';
/** Ordering minimizes expected charged time until first success while preserving
 * the exact selected fixed portfolio and its worst-case time/shot limits. */
export interface BackendRetryOrderRequest {
  readonly portfolio: BackendRetryPortfolioRequest;
  readonly maxDpStates: number;
  readonly maxOrderingWork: number;
}
type F = { n: bigint; d: bigint };
const O: F = { n: 1n, d: 1n },
  Z: F = { n: 0n, d: 1n };
const pos = (n: number) => Number.isSafeInteger(n) && n > 0;
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const out = (x: F) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
export function orderBackendRetryPortfolio(r: BackendRetryOrderRequest) {
  if (
    !pos(r.maxDpStates) ||
    r.maxDpStates > 100000 ||
    !pos(r.maxOrderingWork) ||
    r.maxOrderingWork > 10000000
  )
    throw new RangeError('Invalid bounded backend ordering');
  const q = structuredClone(r.portfolio),
    portfolio = selectBackendRetryPortfolio(q);
  const counts = portfolio.selected.map((x) => x.attempts),
    stride: number[] = [];
  let states = 1,
    work = 0;
  for (const count of counts) {
    stride.push(states);
    states *= count + 1;
    if (states > r.maxDpStates) throw new RangeError('Backend ordering state budget exhausted');
  }
  const charge = () => {
    if (work === r.maxOrderingWork) throw new RangeError('Backend ordering work exhausted');
    work++;
  };
  function f(n: bigint, d = 1n): F {
    charge();
    if (n < 0n || d <= 0n) throw new Error('Invalid ordering fraction');
    const g = gcd(n, d),
      a = n / g,
      b = d / g;
    if (a.toString(2).length > q.maxIntegerBits || b.toString(2).length > q.maxIntegerBits)
      throw new RangeError('Backend ordering integer budget exceeded');
    return { n: a, d: b };
  }
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d),
    mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d);
  const factors = q.scenarios.map((s) => {
    const probabilities = new Map(s.probabilities.map((p) => [p.armId, p]));
    return {
      id: s.id,
      weight: f(BigInt(s.weightNumerator), BigInt(s.weightDenominator)),
      powers: q.arms.map((a, i) => {
        const p = probabilities.get(a.id)!,
          failure = f(
            BigInt(p.successDenominator) - BigInt(p.successNumerator),
            BigInt(p.successDenominator),
          );
        const vals = [O];
        for (let k = 1; k <= counts[i]!; k++) vals.push(mul(vals[k - 1]!, failure));
        return vals;
      }),
    };
  });
  const decode = (s: number) => counts.map((k, i) => Math.floor(s / stride[i]!) % (k + 1));
  function survival(c: number[]) {
    return factors.reduce(
      (sum, s) =>
        add(
          sum,
          s.powers.reduce((v, arm, i) => mul(v, arm[c[i]!]!), s.weight),
        ),
      Z,
    );
  }
  interface State {
    time: F;
    shots: F;
    arm: number;
  }
  const dp = Array<State>(states);
  dp[states - 1] = { time: Z, shots: Z, arm: -1 };
  for (let s = states - 2; s >= 0; s--) {
    const used = decode(s),
      p = survival(used);
    let best: State | null = null;
    for (let i = 0; i < counts.length; i++)
      if (used[i]! < counts[i]!) {
        charge();
        const next = dp[s + stride[i]!]!,
          time = add(mul(p, f(BigInt(q.arms[i]!.timeTicks))), next.time),
          shots = add(mul(p, f(BigInt(q.arms[i]!.shots))), next.shots);
        if (
          best === null ||
          cmp(time, best.time) < 0n ||
          (cmp(time, best.time) === 0n && cmp(shots, best.shots) < 0n)
        )
          best = { time, shots, arm: i };
      }
    if (best === null) throw new Error('No ordering transition');
    dp[s] = best;
  }
  let at = 0,
    time = Z,
    shots = Z;
  const trace = [];
  while (at !== states - 1) {
    const i = dp[at]!.arm,
      used = decode(at),
      p = survival(used),
      nextReach = survival(decode(at + stride[i]!));
    if (cmp(nextReach, p) > 0n) throw new Error('Retry survival increased');
    const conditionalSuccess =
      p.n === 0n ? null : out(f(p.n * nextReach.d - nextReach.n * p.d, p.n * nextReach.d));
    const posterior =
      p.n === 0n
        ? null
        : factors.map((s) => {
            const mass = s.powers.reduce((v, arm, j) => mul(v, arm[used[j]!]!), s.weight);
            return { scenarioId: s.id, probability: out(f(mass.n * p.d, mass.d * p.n)) };
          });
    const t = mul(p, f(BigInt(q.arms[i]!.timeTicks))),
      s = mul(p, f(BigInt(q.arms[i]!.shots)));
    trace.push({
      armId: q.arms[i]!.id,
      reachProbability: out(p),
      conditionalSuccess,
      posteriorAfterPriorFailures: posterior,
      expectedTimeContribution: out(t),
      expectedShotContribution: out(s),
    });
    time = add(time, t);
    shots = add(shots, s);
    at += stride[i]!;
  }
  if (cmp(time, dp[0]!.time) !== 0n || cmp(shots, dp[0]!.shots) !== 0n)
    throw new Error('Ordering trace replay mismatch');
  const failure = survival(counts);
  if (
    failure.n.toString() !== portfolio.failureProbability.numerator ||
    failure.d.toString() !== portfolio.failureProbability.denominator
  )
    throw new Error('Ordering changed fixed portfolio reliability');
  return {
    portfolio,
    ordering: 'minimum-expected-time-fixed-counts' as const,
    trace,
    expectedTimeTicks: out(time),
    expectedShots: out(shots),
    dpStates: states,
    orderingWork: work,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
