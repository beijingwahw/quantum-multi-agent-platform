/** Stationary discrete Gaussian AR(1) dephasing reference motivated by
 * arXiv:2603.04524 SchWARMA/OU model. Exact covariance for commuting
 * signed phase exposures, not a simulation of arbitrary interleaved gates. */
interface Rat {
  n: bigint;
  d: bigint;
}
interface Ratio {
  readonly numerator: number;
  readonly denominator: number;
}
function gcd(a: bigint, b: bigint) {
  a = a < 0n ? -a : a;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
function frac(n: bigint, d: bigint): Rat {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
const add = (a: Rat, b: Rat) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const mul = (a: Rat, b: Rat) => frac(a.n * b.n, a.d * b.d);
const compare = (a: Rat, b: Rat) => a.n * b.d - b.n * a.d;
const integer = (x: bigint): Rat => ({ n: x, d: 1n });
const out = (x: Rat) => ({ numerator: x.n.toString(), denominator: x.d.toString() });
const bounded = (x: number, min: number, max: number) =>
  Number.isSafeInteger(x) && x >= min && x <= max;
function read(x: Ratio, negative = false) {
  if (
    !bounded(x.numerator, negative ? -1_000_000 : 0, 1_000_000) ||
    !bounded(x.denominator, 1, 1_000_000)
  )
    throw new RangeError('Invalid dephasing ratio');
  return frac(BigInt(x.numerator), BigInt(x.denominator));
}
export interface CorrelatedDephasingRequest {
  readonly correlation: Ratio;
  readonly stationaryVariance: Ratio;
  readonly exposures: ReadonlyArray<{ readonly tick: number; readonly weight: number }>;
  readonly maxEchoes: number;
  readonly maxWork: number;
}
export function optimizeCorrelatedDephasing(r: CorrelatedDephasingRequest) {
  const rho = read(r.correlation, true),
    scale = read(r.stationaryVariance);
  if (
    rho.n > rho.d ||
    rho.n < -rho.d ||
    r.exposures.length < 1 ||
    r.exposures.length > 32 ||
    !bounded(r.maxEchoes, 0, r.exposures.length - 1) ||
    !bounded(r.maxWork, 1, 500_000)
  )
    throw new RangeError('Invalid bounded stationary dephasing request');
  const n = r.exposures.length,
    x = r.exposures;
  for (const [i, t] of x.entries())
    if (
      !bounded(t.tick, 0, 512) ||
      !bounded(t.weight, 1, 1000) ||
      (i > 0 && t.tick <= x[i - 1]!.tick)
    )
      throw new RangeError('Invalid ordered exposure ledger');
  const powers = x.map((t, i) =>
    i === 0
      ? integer(0n)
      : frac(rho.n ** BigInt(t.tick - x[i - 1]!.tick), rho.d ** BigInt(t.tick - x[i - 1]!.tick)),
  );
  type Entry = { q: Rat; variance: Rat; sign: 1 | -1; echoes: number; prev: Entry | null };
  const first = x[0]!.weight;
  let states = new Map<string, Entry>([
    [
      'first',
      {
        q: integer(BigInt(first)),
        variance: integer(BigInt(first * first)),
        sign: 1,
        echoes: 0,
        prev: null,
      },
    ],
  ]);
  let work = 0;
  for (let i = 1; i < n; i++) {
    const next = new Map<string, Entry>();
    for (const p of states.values())
      for (const sign of [1, -1] as const) {
        if (++work > r.maxWork)
          return {
            status: 'budget-exhausted' as const,
            work,
            scope: 'stationary-gaussian-commuting-covariance-not-general-circuit' as const,
          };
        const echoes = p.echoes + (sign === p.sign ? 0 : 1);
        if (echoes > (scale.n === 0n ? 0 : r.maxEchoes)) continue;
        const prior = mul(p.q, powers[i]!),
          a = BigInt(sign * x[i]!.weight),
          q = add(prior, integer(a));
        const variance = add(p.variance, add(integer(a * a), mul(integer(2n * a), prior)));
        const key = echoes + ':' + sign + ':' + q.n + '/' + q.d;
        const old = next.get(key);
        if (!old || compare(variance, old.variance) < 0n)
          next.set(key, { q, variance, sign, echoes, prev: p });
      }
    states = next;
  }
  const best = [...states.values()].reduce((a, b) =>
    compare(a.variance, b.variance) < 0n ||
    (compare(a.variance, b.variance) === 0n && a.echoes <= b.echoes)
      ? a
      : b,
  );
  let now: Entry | null = best;
  const signs: Array<1 | -1> = [];
  while (now) {
    signs.push(now.sign);
    now = now.prev;
  }
  signs.reverse();
  // Independently replay the chosen full covariance, and comparison cases.
  function full(s: readonly number[]) {
    let value = integer(0n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= i; j++) {
        const gap = BigInt(x[i]!.tick - x[j]!.tick),
          factor = frac(rho.n ** gap, rho.d ** gap);
        value = add(
          value,
          mul(
            integer(BigInt((i === j ? 1 : 2) * s[i]! * s[j]! * x[i]!.weight * x[j]!.weight)),
            factor,
          ),
        );
      }
    return value;
  }
  const check = full(signs);
  if (signs.length !== n || compare(check, best.variance) !== 0n || check.n < 0n)
    throw new Error('Correlated dephasing replay failed');
  const chosen = mul(check, scale),
    noEcho = mul(full(Array<number>(n).fill(1)), scale),
    white = mul(integer(x.reduce((s, a) => s + BigInt(a.weight * a.weight), 0n)), scale);
  // For Gaussian R_Z noise on |+>, I=(1-exp(-V/2))/2.
  // Exact rational envelope via exp(y)>=1+y and 1-exp(-y)<=y.
  const lower = frac(chosen.n, 2n * (2n * chosen.d + chosen.n)),
    linear = frac(chosen.n, 4n * chosen.d),
    upper = compare(linear, frac(1n, 2n)) > 0n ? frac(1n, 2n) : linear;
  return {
    status: 'optimal-in-declared-echo-family' as const,
    work,
    echoes: best.echoes,
    signs,
    phaseVariance: out(chosen),
    noEchoPhaseVariance: out(noEcho),
    independentSameMarginalVariance: out(white),
    plusStateInfidelityLower: out(lower),
    plusStateInfidelityUpper: out(upper),
    scope: 'stationary-gaussian-commuting-covariance-not-general-circuit' as const,
  };
}

export interface IndependentDephasingEchoBudgetRequest {
  readonly qubits: ReadonlyArray<{
    readonly id: string;
    readonly model: Omit<CorrelatedDephasingRequest, 'maxWork'>;
  }>;
  readonly totalEchoBudget: number;
  readonly maxWork: number;
}
/** Exact allocation across independent phase-noise sources in a declared
 * GHZ-like commuting phase-coherence model. Per-qubit sign schedules are
 * optimized first; then a finite knapsack minimizes total phase variance. */
export function allocateIndependentDephasingEchoBudget(r: IndependentDephasingEchoBudgetRequest) {
  if (
    r.qubits.length < 1 ||
    r.qubits.length > 8 ||
    !bounded(r.totalEchoBudget, 0, 64) ||
    !bounded(r.maxWork, 1, 2_000_000)
  )
    throw new RangeError('Invalid bounded independent dephasing budget');
  const ids = new Set<string>();
  for (const q of r.qubits) {
    if (typeof q.id !== 'string' || !q.id.trim() || q.id.length > 128 || ids.has(q.id))
      throw new RangeError('Invalid dephasing source identity');
    ids.add(q.id);
  }
  type Candidate = Extract<
    ReturnType<typeof optimizeCorrelatedDephasing>,
    { status: 'optimal-in-declared-echo-family' }
  >;
  function decode(x: { numerator: string; denominator: string }) {
    return frac(BigInt(x.numerator), BigInt(x.denominator));
  }
  type Entry = { cost: Rat; choices: Candidate[] };
  let dp = new Map<number, Entry>([[0, { cost: integer(0n), choices: [] }]]);
  let work = 0,
    baseline = integer(0n),
    white = integer(0n);
  const scope =
    'allocation-across-independent-commuting-phase-sources-not-general-circuit' as const;
  for (const q of r.qubits) {
    if (!bounded(q.model.maxEchoes, 0, q.model.exposures.length - 1))
      throw new RangeError('Invalid source echo cap');
    const options = new Map<number, Candidate>();
    for (let limit = 0; limit <= Math.min(q.model.maxEchoes, r.totalEchoBudget); limit++) {
      if (work >= r.maxWork) return { status: 'budget-exhausted' as const, work, scope };
      const a = optimizeCorrelatedDephasing({
        ...q.model,
        maxEchoes: limit,
        maxWork: Math.min(500000, r.maxWork - work),
      });
      work += a.work;
      if (a.status !== 'optimal-in-declared-echo-family')
        return { status: 'budget-exhausted' as const, work, scope };
      if (limit === 0) {
        baseline = add(baseline, decode(a.noEchoPhaseVariance));
        white = add(white, decode(a.independentSameMarginalVariance));
      }
      const prior = options.get(a.echoes);
      if (prior === undefined || compare(decode(a.phaseVariance), decode(prior.phaseVariance)) < 0n)
        options.set(a.echoes, a);
    }
    const next = new Map<number, Entry>();
    for (const [used, p] of dp.entries())
      for (const [count, a] of options.entries()) {
        if (++work > r.maxWork) return { status: 'budget-exhausted' as const, work, scope };
        const echoes = used + count;
        if (echoes > r.totalEchoBudget) continue;
        const cost = add(p.cost, decode(a.phaseVariance)),
          previous = next.get(echoes);
        if (previous === undefined || compare(cost, previous.cost) < 0n)
          next.set(echoes, { cost, choices: [...p.choices, a] });
      }
    dp = next;
  }
  const [used, best] = [...dp.entries()].reduce((a, b) =>
    compare(a[1].cost, b[1].cost) < 0n || (compare(a[1].cost, b[1].cost) === 0n && a[0] <= b[0])
      ? a
      : b,
  );
  const replay = best.choices.reduce((s, a) => add(s, decode(a.phaseVariance)), integer(0n));
  if (compare(replay, best.cost) !== 0n || best.choices.reduce((s, a) => s + a.echoes, 0) !== used)
    throw new Error('Independent echo allocation replay failed');
  const lower = frac(replay.n, 2n * (2n * replay.d + replay.n)),
    linear = frac(replay.n, 4n * replay.d),
    upper = compare(linear, frac(1n, 2n)) > 0n ? frac(1n, 2n) : linear;
  return {
    status: 'optimal-declared-global-echo-budget' as const,
    scope,
    work,
    echoes: used,
    phaseVariance: out(replay),
    noEchoPhaseVariance: out(baseline),
    independentSameMarginalVariance: out(white),
    coherenceStateInfidelityLower: out(lower),
    coherenceStateInfidelityUpper: out(upper),
    assignments: best.choices.map((a, i) => ({
      id: r.qubits[i]!.id,
      echoes: a.echoes,
      signs: a.signs,
      phaseVariance: a.phaseVariance,
    })),
  };
}

export interface CorrelatedDephasingTimingRequest {
  readonly correlation: Ratio;
  readonly stationaryVariance: Ratio;
  readonly exposures: ReadonlyArray<{
    readonly earliestTick: number;
    readonly latestTick: number;
    readonly weight: number;
  }>;
  readonly horizon: number;
  readonly maxEchoes: number;
  readonly maxWork: number;
}
/** Joint exact idle-gap placement and echo scheduling in the commuting
 * stationary AR(1) phase model. A state is sufficient at a fixed tick
 * when last sign, echo count, and accumulated covariance prefix agree. */
export function optimizeCorrelatedDephasingTiming(r: CorrelatedDephasingTimingRequest) {
  const rho = read(r.correlation, true),
    scale = read(r.stationaryVariance);
  if (
    rho.n > rho.d ||
    rho.n < -rho.d ||
    !bounded(r.horizon, 0, 64) ||
    r.exposures.length < 1 ||
    r.exposures.length > 16 ||
    !bounded(r.maxEchoes, 0, r.exposures.length - 1) ||
    !bounded(r.maxWork, 1, 500000)
  )
    throw new RangeError('Invalid bounded dephasing timing request');
  for (const x of r.exposures)
    if (
      !bounded(x.earliestTick, 0, r.horizon) ||
      !bounded(x.latestTick, x.earliestTick, r.horizon) ||
      !bounded(x.weight, 1, 1000)
    )
      throw new RangeError('Invalid exposure timing window');
  const scope =
    'optimal-declared-commuting-gaussian-exposure-timing-not-general-device-schedule' as const;
  const earliest: number[] = [];
  for (const x of r.exposures) {
    const t = Math.max(
      x.earliestTick,
      earliest.length === 0 ? 0 : earliest[earliest.length - 1]! + 1,
    );
    if (t > x.latestTick) return { status: 'infeasible-timing-windows' as const, work: 0, scope };
    earliest.push(t);
  }
  if (scale.n === 0n)
    return {
      status: 'optimal-in-declared-timing-and-echo-family' as const,
      scope,
      work: 0,
      echoes: 0,
      completionTick: earliest[earliest.length - 1]!,
      schedule: earliest.map((tick, i) => ({
        tick,
        sign: 1 as const,
        weight: r.exposures[i]!.weight,
      })),
      phaseVariance: out(integer(0n)),
      earliestNoEchoVariance: out(integer(0n)),
    };
  const n = r.exposures.length,
    powers = Array.from({ length: r.horizon + 1 }, (_, i) =>
      frac(rho.n ** BigInt(i), rho.d ** BigInt(i)),
    );
  type Entry = {
    tick: number;
    sign: 1 | -1;
    echoes: number;
    q: Rat;
    variance: Rat;
    prev: Entry | null;
  };
  let states = new Map<string, Entry>(),
    work = 0;
  const f = r.exposures[0]!;
  for (let t = f.earliestTick; t <= f.latestTick; t++) {
    if (++work > r.maxWork) return { status: 'budget-exhausted' as const, work, scope };
    states.set(String(t), {
      tick: t,
      sign: 1,
      echoes: 0,
      q: integer(BigInt(f.weight)),
      variance: integer(BigInt(f.weight * f.weight)),
      prev: null,
    });
  }
  for (let i = 1; i < n; i++) {
    const f = r.exposures[i]!,
      next = new Map<string, Entry>();
    for (const prev of states.values())
      for (let tick = Math.max(f.earliestTick, prev.tick + 1); tick <= f.latestTick; tick++)
        for (const sign of [1, -1] as const) {
          if (++work > r.maxWork) return { status: 'budget-exhausted' as const, work, scope };
          const echoes = prev.echoes + (sign === prev.sign ? 0 : 1);
          if (echoes > (scale.n === 0n ? 0 : r.maxEchoes)) continue;
          const old = mul(prev.q, powers[tick - prev.tick]!),
            a = BigInt(sign * f.weight),
            q = add(old, integer(a));
          const variance = add(prev.variance, add(integer(a * a), mul(integer(2n * a), old)));
          const key = tick + ':' + sign + ':' + echoes + ':' + q.n + '/' + q.d;
          const v = next.get(key);
          if (v === undefined || compare(variance, v.variance) < 0n)
            next.set(key, { tick, sign, echoes, q, variance, prev });
        }
    states = next;
  }
  let best: Entry | null = null;
  for (const a of states.values())
    if (
      best === null ||
      compare(a.variance, best.variance) < 0n ||
      (compare(a.variance, best.variance) === 0n &&
        (a.echoes < best.echoes || (a.echoes === best.echoes && a.tick < best.tick)))
    )
      best = a;
  if (best === null)
    throw new Error('Greedy timing feasibility cannot disappear in complete search');
  const ticks: number[] = [],
    signs: Array<1 | -1> = [];
  let z: Entry | null = best;
  while (z !== null) {
    ticks.push(z.tick);
    signs.push(z.sign);
    z = z.prev;
  }
  ticks.reverse();
  signs.reverse();
  function full(t: readonly number[], s: readonly number[]) {
    let v = integer(0n);
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= i; j++) {
        const f = r.exposures[i]!.weight,
          g = r.exposures[j]!.weight;
        v = add(
          v,
          mul(integer(BigInt((i === j ? 1 : 2) * s[i]! * s[j]! * f * g)), powers[t[i]! - t[j]!]!),
        );
      }
    return v;
  }
  const replay = full(ticks, signs);
  if (
    ticks.length !== n ||
    ticks.some(
      (t, i) =>
        t < r.exposures[i]!.earliestTick ||
        t > r.exposures[i]!.latestTick ||
        (i > 0 && t <= ticks[i - 1]!),
    ) ||
    compare(replay, best.variance) !== 0n ||
    replay.n < 0n ||
    signs.filter((s, i) => i > 0 && s !== signs[i - 1]).length !== best.echoes
  )
    throw new Error('Dephasing schedule replay failed');
  const v = mul(replay, scale),
    base = mul(full(earliest, Array<number>(n).fill(1)), scale);
  return {
    status: 'optimal-in-declared-timing-and-echo-family' as const,
    scope,
    work,
    echoes: best.echoes,
    completionTick: best.tick,
    schedule: ticks.map((tick, i) => ({ tick, sign: signs[i]!, weight: r.exposures[i]!.weight })),
    phaseVariance: out(v),
    earliestNoEchoVariance: out(base),
  };
}

export interface SharedSourceDephasingRequest {
  readonly qubits: number;
  /** Each independent stationary Gaussian source couples to every qubit
   * through the specified signed integer mixing coefficients. */
  readonly sources: ReadonlyArray<{
    readonly correlation: Ratio;
    readonly stationaryVariance: Ratio;
    readonly mixing: readonly number[];
  }>;
  readonly exposures: ReadonlyArray<{ readonly tick: number; readonly weights: readonly number[] }>;
  readonly maxEchoes: number;
  readonly maxWork: number;
}
/** Shared-source phase covariance explicitly retains cross-qubit terms.
 * Source factorization ensures a positive semidefinite spatial law without
 * declaring arbitrary correlations independent. Exact bounded sign-mask DP
 * for a GHZ-like commuting phase-coherence model only. */
export function optimizeSharedSourceDephasing(r: SharedSourceDephasingRequest) {
  if (
    !bounded(r.qubits, 1, 4) ||
    r.sources.length < 1 ||
    r.sources.length > 4 ||
    r.exposures.length < 1 ||
    r.exposures.length > 8 ||
    !bounded(r.maxEchoes, 0, r.qubits * (r.exposures.length - 1)) ||
    !bounded(r.maxWork, 1, 500000)
  )
    throw new RangeError('Invalid bounded shared-source model');
  const n = r.exposures.length,
    q = r.qubits;
  const sources = r.sources.map((s) => {
    const rho = read(s.correlation, true),
      variance = read(s.stationaryVariance);
    if (
      rho.n > rho.d ||
      rho.n < -rho.d ||
      s.mixing.length !== q ||
      s.mixing.some((x) => !bounded(x, -1000, 1000))
    )
      throw new RangeError('Invalid shared-source covariance factor');
    return { rho, variance, mixing: s.mixing.map(BigInt) };
  });
  for (const [i, x] of r.exposures.entries()) {
    if (
      !bounded(x.tick, 0, 64) ||
      x.weights.length !== q ||
      x.weights.some((w) => !bounded(w, 0, 1000)) ||
      (i > 0 && x.tick <= r.exposures[i - 1]!.tick)
    )
      throw new RangeError('Invalid shared-source exposure');
  }
  const scope = 'exact-shared-source-commuting-phase-covariance-not-general-circuit' as const;
  const sign = (mask: number, i: number) => ((mask >> i) & 1 ? -1n : 1n);
  const values = (t: number, mask: number) =>
    sources.map((s) =>
      s.mixing.reduce(
        (sum, c, j) => sum + c * BigInt(r.exposures[t]!.weights[j]!) * sign(mask, j),
        0n,
      ),
    );
  const powers = sources.map((s) =>
    Array.from({ length: 65 }, (_, i) => frac(s.rho.n ** BigInt(i), s.rho.d ** BigInt(i))),
  );
  type Entry = { mask: number; echoes: number; prefix: Rat[]; variance: Rat; prev: Entry | null };
  const first = values(0, 0);
  let dp = new Map<string, Entry>([
    [
      'first',
      {
        mask: 0,
        echoes: 0,
        prefix: first.map(integer),
        variance: first.reduce(
          (v, a, j) => add(v, mul(integer(a * a), sources[j]!.variance)),
          integer(0n),
        ),
        prev: null,
      },
    ],
  ]);
  let work = 0;
  function popcount(v: number) {
    let x = 0;
    while (v) {
      v &= v - 1;
      x++;
    }
    return x;
  }
  for (let t = 1; t < n; t++) {
    const next = new Map<string, Entry>(),
      gap = r.exposures[t]!.tick - r.exposures[t - 1]!.tick;
    for (const prev of dp.values())
      for (let mask = 0; mask < 1 << q; mask++) {
        if (++work > r.maxWork) return { status: 'budget-exhausted' as const, work, scope };
        const echoes = prev.echoes + popcount(prev.mask ^ mask);
        if (echoes > r.maxEchoes) continue;
        const v = values(t, mask),
          prefix: Rat[] = [];
        let variance = prev.variance;
        for (const [j, a] of v.entries()) {
          const old = mul(prev.prefix[j]!, powers[j]![gap]!);
          prefix.push(add(old, integer(a)));
          variance = add(
            variance,
            mul(sources[j]!.variance, add(integer(a * a), mul(integer(2n * a), old))),
          );
        }
        const key = mask + ':' + echoes + ':' + prefix.map((a) => a.n + '/' + a.d).join(',');
        const existing = next.get(key);
        if (existing === undefined || compare(variance, existing.variance) < 0n)
          next.set(key, { mask, echoes, prefix, variance, prev });
      }
    dp = next;
  }
  const best = [...dp.values()].reduce((a, b) =>
    compare(a.variance, b.variance) < 0n ||
    (compare(a.variance, b.variance) === 0n && a.echoes <= b.echoes)
      ? a
      : b,
  );
  const masks: number[] = [];
  let p: Entry | null = best;
  while (p !== null) {
    masks.push(p.mask);
    p = p.prev;
  }
  masks.reverse();
  function full(m: readonly number[], discardCrossQubit: boolean) {
    let total = integer(0n);
    for (let i = 0; i < n; i++)
      for (let k = 0; k <= i; k++) {
        const gap = r.exposures[i]!.tick - r.exposures[k]!.tick,
          ai = values(i, m[i]!),
          ak = values(k, m[k]!);
        for (const [j, s] of sources.entries()) {
          let coefficient = ai[j]! * ak[j]!;
          if (discardCrossQubit)
            coefficient = s.mixing.reduce(
              (sum, c, l) =>
                sum +
                c *
                  c *
                  sign(m[i]!, l) *
                  sign(m[k]!, l) *
                  BigInt(r.exposures[i]!.weights[l]!) *
                  BigInt(r.exposures[k]!.weights[l]!),
              0n,
            );
          total = add(
            total,
            mul(integer(BigInt(i === k ? 1 : 2) * coefficient), mul(s.variance, powers[j]![gap]!)),
          );
        }
      }
    return total;
  }
  const chosen = full(masks, false),
    baseline = full(Array<number>(n).fill(0), false),
    falseIndependent = full(masks, true);
  if (
    compare(chosen, best.variance) !== 0n ||
    chosen.n < 0n ||
    falseIndependent.n < 0n ||
    masks.length !== n ||
    masks.reduce((s, m, i) => s + (i > 0 ? popcount(m ^ masks[i - 1]!) : 0), 0) !== best.echoes
  )
    throw new Error('Shared-source covariance replay failed');
  return {
    status: 'optimal-in-declared-shared-source-echo-family' as const,
    scope,
    work,
    echoes: best.echoes,
    schedule: masks.map((mask, t) => ({
      tick: r.exposures[t]!.tick,
      signs: Array.from({ length: q }, (_, i) => Number(sign(mask, i))),
    })),
    phaseVariance: out(chosen),
    noEchoPhaseVariance: out(baseline),
    discardedCrossQubitCovarianceApproximation: out(falseIndependent),
  };
}

export interface CorrelatedEchoRiskRequest {
  readonly model: Omit<CorrelatedDephasingRequest, 'maxWork'>;
  /** Declared stochastic bad-pulse probability upper, not a calibrated rate. */
  readonly badPulseProbabilityUpper: Ratio;
  readonly maxWork: number;
}
/** Select by conservative state-failure bound rather than minimizing phase
 * variance while silently treating every echo as perfect. A union bound
 * charges each stochastic bad pulse; no independence of pulse faults is
 * required for this upper bound. */
export function selectCorrelatedEchoRiskPlan(r: CorrelatedEchoRiskRequest) {
  const pulse = read(r.badPulseProbabilityUpper);
  if (
    pulse.n > pulse.d ||
    !bounded(r.maxWork, 1, 500000) ||
    !bounded(r.model.maxEchoes, 0, r.model.exposures.length - 1)
  )
    throw new RangeError('Invalid echo fault-risk request');
  const scope =
    'minimum-declared-commuting-dephasing-plus-bad-pulse-union-bound-not-device-fidelity' as const;
  let work = 0;
  const candidates = new Map<
    number,
    {
      plan: Extract<
        ReturnType<typeof optimizeCorrelatedDephasing>,
        { status: 'optimal-in-declared-echo-family' }
      >;
      risk: Rat;
    }
  >();
  for (let cap = 0; cap <= r.model.maxEchoes; cap++) {
    if (work >= r.maxWork) return { status: 'budget-exhausted' as const, work, scope };
    const a = optimizeCorrelatedDephasing({
      ...r.model,
      maxEchoes: cap,
      maxWork: r.maxWork - work,
    });
    work += a.work;
    if (a.status !== 'optimal-in-declared-echo-family')
      return { status: 'budget-exhausted' as const, work, scope };
    const phase = frac(
      BigInt(a.plusStateInfidelityUpper.numerator),
      BigInt(a.plusStateInfidelityUpper.denominator),
    );
    const raw = add(phase, mul(integer(BigInt(a.echoes)), pulse)),
      risk = compare(raw, integer(1n)) > 0n ? integer(1n) : raw;
    const old = candidates.get(a.echoes);
    if (old === undefined || compare(risk, old.risk) < 0n)
      candidates.set(a.echoes, { plan: a, risk });
  }
  const best = [...candidates.values()].reduce((a, b) =>
    compare(a.risk, b.risk) < 0n ||
    (compare(a.risk, b.risk) === 0n && a.plan.echoes <= b.plan.echoes)
      ? a
      : b,
  );
  return {
    status: 'optimal-declared-risk-upper-bound' as const,
    scope,
    work,
    selected: best.plan,
    combinedInfidelityUpper: out(best.risk),
    alternatives: [...candidates.values()]
      .map((a) => ({
        echoes: a.plan.echoes,
        phaseVariance: a.plan.phaseVariance,
        combinedInfidelityUpper: out(a.risk),
      }))
      .sort((a, b) => a.echoes - b.echoes),
  };
}
