import { createHash } from 'node:crypto';
/** Fixed non-adaptive backend retry allocation under a common latent calibration.
 * Attempts are assumed independent only conditional on the same scenario. */
export interface BackendRetryPortfolioRequest {
  readonly targetDigest: string;
  readonly contextId: string;
  readonly evidenceOrigin: 'measured' | 'simulated' | 'synthetic';
  readonly arms: ReadonlyArray<{
    readonly id: string;
    readonly timeTicks: number;
    readonly shots: number;
    readonly maxAttempts: number;
  }>;
  readonly scenarios: ReadonlyArray<{
    readonly id: string;
    readonly weightNumerator: number | string;
    readonly weightDenominator: number | string;
    readonly probabilities: ReadonlyArray<{
      readonly armId: string;
      readonly successNumerator: number | string;
      readonly successDenominator: number | string;
    }>;
  }>;
  /** Default minimizes mean failure; robust mode minimizes the worst positive-weight scenario. */
  readonly criterion?: 'posterior-mean' | 'worst-positive-weight-scenario';
  readonly maxTimeTicks: number;
  readonly maxShots: number;
  readonly targetSuccessNumerator: number;
  readonly targetSuccessDenominator: number;
  readonly maxWork: number;
  readonly maxIntegerBits: number;
}
type F = { n: bigint; d: bigint };
const Z: F = { n: 0n, d: 1n },
  O: F = { n: 1n, d: 1n };
const abs = (x: bigint) => (x < 0n ? -x : x);
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => nonneg(x) && x > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
function gcd(a: bigint, b: bigint) {
  a = abs(a);
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const out = (x: F) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
const cmp = (a: F, b: F) => a.n * b.d - b.n * a.d;
/** Canonical integer fractions can preserve exact calibration output beyond
 * the safe binary64 range; unbounded or noncanonical inputs are refused. */
export function parseBackendRetryFraction(n: number | string, d: number | string, bits: number): F {
  if (!pos(bits) || bits > 65536) throw new RangeError('Invalid retry integer budget');
  const parse = (v: number | string) => {
    if (typeof v === 'number') {
      if (!Number.isSafeInteger(v) || v < 0) throw new RangeError('Invalid retry fraction integer');
      return BigInt(v);
    }
    if (typeof v !== 'string' || v.length > Math.ceil(bits / 3) + 1 || !/^(0|[1-9][0-9]*)$/.test(v))
      throw new RangeError('Invalid bounded retry fraction integer');
    return BigInt(v);
  };
  const a = parse(n),
    b = parse(d);
  if (b <= 0n || a > b || a.toString(2).length > bits || b.toString(2).length > bits)
    throw new RangeError('Invalid bounded retry probability fraction');
  return { n: a, d: b };
}
export function selectBackendRetryPortfolio(r: BackendRetryPortfolioRequest) {
  const criterion = r.criterion ?? 'posterior-mean';
  const rawCriterion: unknown = criterion;
  if (
    (rawCriterion !== 'posterior-mean' && rawCriterion !== 'worst-positive-weight-scenario') ||
    typeof r.targetDigest !== 'string' ||
    !/^[a-f0-9]{64}$/.test(r.targetDigest) ||
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !['measured', 'simulated', 'synthetic'].includes(r.evidenceOrigin) ||
    !isArray(r.arms) ||
    r.arms.length < 1 ||
    r.arms.length > 12 ||
    !isArray(r.scenarios) ||
    r.scenarios.length < 1 ||
    r.scenarios.length > 32 ||
    !nonneg(r.maxTimeTicks) ||
    !nonneg(r.maxShots) ||
    !nonneg(r.targetSuccessNumerator) ||
    !pos(r.targetSuccessDenominator) ||
    r.targetSuccessNumerator > r.targetSuccessDenominator ||
    !pos(r.maxWork) ||
    r.maxWork > 10000000 ||
    !pos(r.maxIntegerBits) ||
    r.maxIntegerBits > 65536
  )
    throw new RangeError('Invalid bounded backend retry portfolio');
  let work = 0,
    leaves = 0;
  const charge = () => {
    if (work === r.maxWork) throw new RangeError('Backend retry search work exhausted');
    work++;
  };
  function f(a: bigint, b = 1n): F {
    charge();
    if (a < 0n || b <= 0n) throw new RangeError('Invalid retry fraction');
    const g = gcd(a, b),
      n = a / g,
      d = b / g;
    if (n.toString(2).length > r.maxIntegerBits || d.toString(2).length > r.maxIntegerBits)
      throw new RangeError('Retry integer budget exceeded');
    return { n, d };
  }
  const add = (a: F, b: F) => f(a.n * b.d + b.n * a.d, a.d * b.d),
    mul = (a: F, b: F) => f(a.n * b.n, a.d * b.d),
    oneMinus = (a: F) => f(a.d - a.n, a.d);
  const arms = r.arms.map((a) => {
    const raw: unknown = a;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof a.id !== 'string' ||
      !a.id.trim() ||
      !pos(a.timeTicks) ||
      !pos(a.shots) ||
      !nonneg(a.maxAttempts) ||
      a.maxAttempts > 1000
    )
      throw new RangeError('Invalid retry arm');
    return { ...a };
  });
  const ids = new Set(arms.map((x) => x.id));
  if (ids.size !== arms.length) throw new RangeError('Duplicate retry arm');
  let weightSum = Z;
  const scenarioIds = new Set<string>();
  const scenario = r.scenarios.map((s) => {
    const raw: unknown = s;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof s.id !== 'string' ||
      !s.id.trim() ||
      scenarioIds.has(s.id) ||
      !isArray(s.probabilities) ||
      s.probabilities.length !== arms.length
    )
      throw new RangeError('Invalid retry calibration scenario');
    scenarioIds.add(s.id);
    const rawWeight = parseBackendRetryFraction(
      s.weightNumerator,
      s.weightDenominator,
      r.maxIntegerBits,
    );
    const weight = f(rawWeight.n, rawWeight.d);
    weightSum = add(weightSum, weight);
    const probs = new Map<string, F>();
    for (const v of s.probabilities) {
      const raw: unknown = v;
      if (raw === null || typeof raw !== 'object' || !ids.has(v.armId) || probs.has(v.armId))
        throw new RangeError('Invalid scenario backend probability');
      const rawProbability = parseBackendRetryFraction(
        v.successNumerator,
        v.successDenominator,
        r.maxIntegerBits,
      );
      probs.set(v.armId, f(rawProbability.n, rawProbability.d));
    }
    return { id: s.id, weight, probs };
  });
  if (cmp(weightSum, O) !== 0n) throw new RangeError('Retry scenario weights must sum to one');
  const T = BigInt(r.maxTimeTicks),
    S = BigInt(r.maxShots);
  const cap = arms.map((a) =>
    Number(
      [BigInt(a.maxAttempts), T / BigInt(a.timeTicks), S / BigInt(a.shots)].reduce((x, y) =>
        x < y ? x : y,
      ),
    ),
  );
  const powers = scenario.map((s) =>
    arms.map((a, i) => {
      const fail = oneMinus(s.probs.get(a.id)!);
      const v = [O];
      for (let k = 1; k <= cap[i]!; k++) v.push(mul(v[k - 1]!, fail));
      return v;
    }),
  );
  interface Best {
    counts: number[];
    failure: F;
    worst: F;
    time: bigint;
    shots: bigint;
    scenarioFailures: F[];
  }
  let best: Best = {
    counts: arms.map(() => 0),
    failure: O,
    worst: O,
    time: 0n,
    shots: 0n,
    scenarioFailures: scenario.map(() => O),
  };
  const counts = Array<number>(arms.length).fill(0);
  function visit(i: number, time: bigint, shots: bigint, failures: F[]) {
    charge();
    if (i === arms.length) {
      leaves++;
      const failure = failures.reduce((a, v, j) => add(a, mul(v, scenario[j]!.weight)), Z);
      const worst = failures.reduce(
        (a, v, j) => (scenario[j]!.weight.n !== 0n && cmp(v, a) > 0n ? v : a),
        Z,
      );
      const primary =
        criterion === 'posterior-mean' ? cmp(failure, best.failure) : cmp(worst, best.worst);
      const secondary = criterion === 'posterior-mean' ? 0n : cmp(failure, best.failure);
      if (
        primary < 0n ||
        (primary === 0n &&
          (secondary < 0n ||
            (secondary === 0n && (time < best.time || (time === best.time && shots < best.shots)))))
      )
        best = { counts: [...counts], failure, worst, time, shots, scenarioFailures: failures };
      return;
    }
    const a = arms[i]!;
    for (let k = 0; k <= cap[i]!; k++) {
      const t = time + BigInt(k) * BigInt(a.timeTicks),
        b = shots + BigInt(k) * BigInt(a.shots);
      if (t > T || b > S) break;
      counts[i] = k;
      visit(
        i + 1,
        t,
        b,
        failures.map((v, j) => mul(v, powers[j]![i]![k]!)),
      );
    }
  }
  visit(
    0,
    0n,
    0n,
    scenario.map(() => O),
  );
  const chosen = best;
  let plug = O;
  const marginal = arms.map((a, i) => {
    const p = scenario.reduce((s, v) => add(s, mul(v.weight, v.probs.get(a.id)!)), Z),
      fail = oneMinus(p);
    for (let k = 0; k < chosen.counts[i]!; k++) plug = mul(plug, fail);
    return { armId: a.id, sitewiseMeanSuccess: out(p), attempts: chosen.counts[i]! };
  });
  const success = oneMinus(chosen.failure),
    worstSuccess = oneMinus(chosen.worst),
    target = f(BigInt(r.targetSuccessNumerator), BigInt(r.targetSuccessDenominator));
  return {
    targetDigest: r.targetDigest,
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    status: 'optimal-declared-fixed-portfolio' as const,
    criterion,
    selected: marginal,
    timeTicks: chosen.time.toString(),
    shots: chosen.shots.toString(),
    successProbability: out(success),
    failureProbability: out(chosen.failure),
    naiveIndependentMeanSuccess: out(oneMinus(plug)),
    worstPositiveWeightScenarioSuccess: out(worstSuccess),
    meetsPosteriorMeanTarget: cmp(success, target) >= 0,
    meetsWorstPositiveWeightScenarioTarget: cmp(worstSuccess, target) >= 0,
    meetsTarget: cmp(criterion === 'posterior-mean' ? success : worstSuccess, target) >= 0,
    scenarioFailures: scenario.map((s, i) => ({
      id: s.id,
      weight: out(s.weight),
      conditionalFailure: out(chosen.scenarioFailures[i]!),
    })),
    leaves,
    work,
    scope: 'fixed-conditional-iid-common-latent-calibration' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
