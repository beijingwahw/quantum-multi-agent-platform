/** Coherent-reset distributed readout resource ledger, arXiv:2612.45976v1
 * Eq. (3) and the 2n+h qubit query budget. Counts Bell halves, reports
 * classical reply bits separately, and uses a conservative rational
 * bound on the clock readout variance. */
interface Rat {
  n: bigint;
  d: bigint;
}
function gcd(a: bigint, b: bigint) {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}
const frac = (n: bigint, d: bigint): Rat => {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
};
const add = (a: Rat, b: Rat) => frac(a.n * b.d + b.n * a.d, a.d * b.d);
const wire = (a: Rat) => ({ numerator: a.n.toString(), denominator: a.d.toString() });
const int = (x: number, min: number, max: number) =>
  Number.isSafeInteger(x) && x >= min && x <= max;
interface Ratio {
  readonly numerator: number;
  readonly denominator: number;
}
const read = (x: Ratio) => {
  if (
    !int(x.numerator, 1, 1_000_000) ||
    !int(x.denominator, 1, 1_000_000) ||
    x.numerator > x.denominator
  )
    throw new RangeError('Invalid readout ratio');
  return frac(BigInt(x.numerator), BigInt(x.denominator));
};
function clockVarianceUpper(q: number): Rat {
  if (q === 1) return frac(1n, 2n);
  // For x=pi/(2(q+1)) <= pi/4, tan(x) <= x/(1-x²/2).
  // Substitute pi < 355/113 and compute with integers.
  const a = 355n,
    b = 226n * BigInt(q + 1);
  return frac(BigInt(q) * (2n * a * b) ** 2n, BigInt(q + 1) * (2n * b * b - a * a) ** 2n);
}
function clockQueries(t: number) {
  let lo = 0,
    hi = t;
  while (hi - lo > 1) {
    const q = lo + Math.floor((hi - lo) / 2),
      v = clockVarianceUpper(q);
    if (BigInt(t - 1) * v.n <= v.d) hi = q;
    else lo = q;
  }
  return hi;
}
export interface DistributedReadoutRequest {
  readonly qubitsPerRegister: number;
  readonly pairs: number;
  readonly coherentPairLimit: number;
  readonly epsilon: Ratio;
  readonly failureTarget: Ratio;
  readonly maxWork: number;
  readonly qubitBudget?: number;
}
export function optimizeDistributedReadoutLedger(r: DistributedReadoutRequest) {
  if (
    !int(r.qubitsPerRegister, 1, 64) ||
    !int(r.pairs, 1, 4096) ||
    !int(r.coherentPairLimit, 1, r.pairs) ||
    !int(r.maxWork, 1, 20_000_000) ||
    (r.qubitBudget !== undefined && !int(r.qubitBudget, 0, 1_000_000))
  )
    throw new RangeError('Invalid bounded distributed readout ledger');
  const eps = read(r.epsilon),
    alpha = read(r.failureTarget),
    n = r.qubitsPerRegister,
    N = r.pairs,
    L = r.coherentPairLimit;
  const options = Array.from({ length: L }, (_, i) => {
    const t = i + 1,
      h = 1 + Math.ceil(Math.log2(t)),
      direct = t * n;
    if (t === 1) return { t, q: 0, h: 0, cost: direct, reply: 0, variance: frac(1n, 1n) };
    const q = clockQueries(t),
      cost = q * (2 * n + h),
      lambda = clockVarianceUpper(q);
    if (cost >= direct)
      return { t, q: 0, h: 0, cost: direct, reply: 0, variance: frac(1n, BigInt(t)) };
    if (BigInt(t - 1) * lambda.n > lambda.d) throw new Error('Clock precision bound failed');
    return {
      t,
      q,
      h,
      cost,
      reply: q * (2 * n + h),
      variance: add(frac(1n, BigInt(t)), frac(BigInt(t - 1) * lambda.n, BigInt(t) * lambda.d)),
    };
  });
  // Exact bounded DP, minimizing transmitted qubits among partitions
  // where every feedback batch independently meets the readout bound.
  const costs = new Array<number>(N + 1).fill(Infinity),
    choice = new Array<number>(N + 1).fill(0);
  costs[0] = 0;
  let work = 0;
  for (let m = 1; m <= N; m++)
    for (let t = 1; t <= Math.min(m, L); t++) {
      if (++work > r.maxWork) throw new RangeError('Distributed readout partition budget exceeded');
      const cost = costs[m - t]! + options[t - 1]!.cost;
      if (cost < costs[m]!) {
        costs[m] = cost;
        choice[m] = t;
      }
    }
  const partition = new Map<number, number>();
  for (let m = N; m > 0;) {
    const t = choice[m]!;
    partition.set(t, (partition.get(t) ?? 0) + 1);
    m -= t;
  }
  let variance = frac(0n, 1n),
    qubits = 0,
    classicalReplies = 0,
    queries = 0;
  const batches = [...partition.entries()]
    .sort(([a], [b]) => b - a)
    .map(([t, count]) => {
      const o = options[t - 1]!;
      qubits += count * o.cost;
      classicalReplies += count * o.reply;
      queries += count * o.q;
      variance = add(
        variance,
        frac(BigInt(count * t * t) * o.variance.n, BigInt(N * N) * o.variance.d),
      );
      return {
        pairs: t,
        count,
        method: o.q === 0 ? 'one-way-direct' : 'feedback-clock',
        queriesPerBatch: o.q,
        tagQubits: o.h,
        transmittedQubitsPerBatch: o.cost,
        classicalReplyBitsPerBatch: o.reply,
        varianceUpper: wire(o.variance),
      };
    });
  if (qubits !== costs[N] || qubits > n * N || variance.n * BigInt(N) > 2n * variance.d)
    throw new Error('Readout ledger replay failed');
  const failure = frac(variance.n * eps.d * eps.d, variance.d * eps.n * eps.n);
  const failUpper = failure.n > failure.d ? frac(1n, 1n) : failure;
  return {
    pairs: N,
    theoremDimensionCondition: (1n << BigInt(n)) * eps.n * eps.n >= eps.d * eps.d,
    coherenceLimit: L,
    oneWayQubits: n * N,
    transmittedQubits: qubits,
    classicalReplyBits: classicalReplies,
    controlledCalls: queries,
    batches,
    worstCaseVarianceUpper: wire(variance),
    chebyshevFailureUpper: wire(failUpper),
    meetsDeclaredFailureTarget: failUpper.n * alpha.d <= alpha.n * failUpper.d,
    withinDeclaredQubitBudget: r.qubitBudget === undefined ? null : qubits <= r.qubitBudget,
    partitionWork: work,
    scope:
      'bounded-ideal-distributed-readout-cost-and-variance-not-hardware-or-global-optimality' as const,
  };
}

export interface DistributedReadoutHardBudgetRequest {
  readonly qubitsPerRegister: number;
  readonly pairs: number;
  readonly coherentPairLimit: number;
  readonly qubitBudget: number;
  readonly maxClockQueries: number;
  readonly maxWork: number;
  readonly epsilon: Ratio;
  readonly failureTarget: Ratio;
}
/** Minimize an outward-rounded worst-case variance upper bound under a
 * hard transmitted-qubit cap in the declared finite batch/clock family.
 * A low query clock is allowed to sacrifice precision, not silently
 * counted as a full-resolution batch. */
export function optimizeDistributedReadoutUnderBudget(r: DistributedReadoutHardBudgetRequest) {
  if (
    !int(r.qubitsPerRegister, 1, 64) ||
    !int(r.pairs, 1, 128) ||
    !int(r.coherentPairLimit, 1, r.pairs) ||
    !int(r.qubitBudget, 0, 32768) ||
    !int(r.maxClockQueries, 1, 64) ||
    !int(r.maxWork, 1, 20_000_000)
  )
    throw new RangeError('Invalid bounded hard-cap readout request');
  const eps = read(r.epsilon),
    alpha = read(r.failureTarget),
    n = r.qubitsPerRegister,
    N = r.pairs,
    L = r.coherentPairLimit;
  const scale = 1n << 40n;
  interface Option {
    t: number;
    q: number;
    cost: number;
    score: bigint;
    reply: number;
  }
  const options: Option[] = [];
  for (let t = 1; t <= L; t++) {
    const direct: Option = { t, q: 0, cost: t * n, score: BigInt(t) * scale, reply: 0 };
    if (direct.cost <= r.qubitBudget) options.push(direct);
    let prior: bigint | null = null;
    if (t === 1) continue;
    const h = 1 + Math.ceil(Math.log2(t));
    for (let q = 1; q <= r.maxClockQueries; q++) {
      const cost = q * (2 * n + h);
      if (cost >= direct.cost || cost > r.qubitBudget) break;
      const lambda = clockVarianceUpper(q);
      const score =
        BigInt(t) * scale + (BigInt(t * (t - 1)) * lambda.n * scale + lambda.d - 1n) / lambda.d;
      if (prior !== null && score >= prior) continue;
      prior = score;
      options.push({ t, q, cost, score, reply: cost });
    }
  }
  interface Entry {
    score: bigint;
    prev: Entry | null;
    option: Option | null;
    cost: number;
  }
  const states = Array.from({ length: N + 1 }, () => new Map<number, Entry>());
  states[0]!.set(0, { score: 0n, prev: null, option: null, cost: 0 });
  let work = 0;
  for (let m = 0; m < N; m++) {
    // Dominance within the same processed-pair count: a lower cost and
    // no larger variance score is never worse for any continuation.
    let best: bigint | null = null;
    for (const [cost, v] of [...states[m]!.entries()].sort(([a], [b]) => a - b)) {
      if (best !== null && v.score >= best) {
        states[m]!.delete(cost);
        continue;
      }
      best = v.score;
    }
    for (const entry of states[m]!.values())
      for (const o of options) {
        if (++work > r.maxWork)
          return {
            status: 'budget-exhausted' as const,
            work,
            scope: 'exact-finite-partition-upper-bound-not-physical-readout' as const,
          };
        if (m + o.t > N || entry.cost + o.cost > r.qubitBudget) continue;
        const q = entry.cost + o.cost,
          b = states[m + o.t]!.get(q),
          score = entry.score + o.score;
        if (!b || score < b.score)
          states[m + o.t]!.set(q, { score, prev: entry, option: o, cost: q });
      }
  }
  const best = [...states[N]!.values()].sort((a, b) =>
    a.score < b.score ? -1 : a.score > b.score ? 1 : a.cost - b.cost,
  )[0];
  if (!best)
    return {
      status: 'cap-infeasible-in-declared-family' as const,
      work,
      scope: 'exact-finite-partition-upper-bound-not-physical-readout' as const,
    };
  let x: Entry | null = best,
    qubits = 0,
    pairs = 0,
    reply = 0,
    score = 0n;
  const counts = new Map<string, { o: Option; count: number }>();
  while (x?.option) {
    const o = x.option,
      key = o.t + ':' + o.q,
      entry = counts.get(key);
    if (entry) entry.count++;
    else counts.set(key, { o, count: 1 });
    pairs += o.t;
    qubits += o.cost;
    reply += o.reply;
    score += o.score;
    x = x.prev;
  }
  if (pairs !== N || qubits !== best.cost || score !== best.score || qubits > r.qubitBudget)
    throw new Error('Hard budget partition replay failed');
  const variance = frac(score, scale * BigInt(N * N)),
    failure = frac(variance.n * eps.d * eps.d, variance.d * eps.n * eps.n);
  const upper = failure.n > failure.d ? frac(1n, 1n) : failure;
  return {
    status: 'optimal-certified-upper-bound-in-declared-family' as const,
    work,
    transmittedQubits: qubits,
    classicalReplyBits: reply,
    worstCaseVarianceUpper: wire(variance),
    chebyshevFailureUpper: wire(upper),
    meetsDeclaredFailureTarget: upper.n * alpha.d <= alpha.n * upper.d,
    batches: [...counts.values()].map(({ o, count }) => ({
      pairs: o.t,
      queriesPerBatch: o.q,
      qubitsPerBatch: o.cost,
      count,
    })),
    scope: 'exact-finite-partition-upper-bound-not-physical-readout' as const,
  };
}
