import { createHash } from 'node:crypto';
import { parseExactProbabilityFraction, serializeExactProbability } from './exact-probability.js';
/** Exact finite independent-acceptance deadline probability for a
 * periodic cohort. Successful outputs, not factory attempts, serve FIFO
 * demand. No assumed average conversion to deterministic throughput. */
export interface ProbabilisticMagicSupplyRequest {
  readonly contextId: string;
  readonly factories: number;
  readonly firstAttemptTick: number;
  readonly periodTicks: number;
  readonly acceptanceNumerator: number;
  readonly acceptanceDenominator: number;
  readonly bufferCapacity: number;
  readonly initialStored: number;
  readonly demands: ReadonlyArray<{
    readonly id: string;
    readonly releaseTick: number;
    readonly deadlineTick: number;
    readonly states: number;
  }>;
  readonly minimumSuccessNumerator: number;
  readonly minimumSuccessDenominator: number;
  readonly maxIntegerBits: number;
  readonly maxDpStates: number;
  readonly maxTransitions: number;
}
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
type CommonMagicSupplyRequest = Omit<
  ProbabilisticMagicSupplyRequest,
  'factories' | 'acceptanceNumerator' | 'acceptanceDenominator'
>;
export interface HeterogeneousProbabilisticMagicSupplyRequest extends CommonMagicSupplyRequest {
  readonly factoryAcceptances: ReadonlyArray<{
    readonly numerator: number | string;
    readonly denominator: number | string;
  }>;
}
type Distribution = (check: (v: bigint) => bigint) => { periodDen: bigint; weights: bigint[] };

function evaluatePeriodicMagicSupply<S extends string>(
  r: CommonMagicSupplyRequest,
  F: number,
  acceptanceIdentity: object,
  distribution: Distribution,
  scope: S,
) {
  const {
    contextId,
    firstAttemptTick: first,
    periodTicks: period,
    bufferCapacity: B,
    initialStored,
    demands,
    minimumSuccessNumerator: tn,
    minimumSuccessDenominator: td,
    maxIntegerBits: bits,
    maxDpStates,
    maxTransitions,
  } = r;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !pos(F) ||
    F > 32 ||
    !nonneg(first) ||
    !pos(period) ||
    !nonneg(B) ||
    B > 512 ||
    !nonneg(initialStored) ||
    initialStored > B ||
    !isArray(demands) ||
    demands.length < 1 ||
    demands.length > 128 ||
    !nonneg(tn) ||
    !pos(td) ||
    tn > td ||
    !pos(bits) ||
    bits > 65536 ||
    !pos(maxDpStates) ||
    maxDpStates > 300000 ||
    !pos(maxTransitions) ||
    maxTransitions > 10000000
  )
    throw new RangeError('Invalid bounded stochastic supply trace');
  let demandTotal = 0,
    prior = 0,
    horizon = 0;
  const ids = new Set<string>();
  const rows = Array.from(demands, (d) => {
    const raw: unknown = d;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof d.id !== 'string' ||
      !d.id.trim() ||
      ids.has(d.id) ||
      !nonneg(d.releaseTick) ||
      d.releaseTick < prior ||
      !nonneg(d.deadlineTick) ||
      d.deadlineTick < d.releaseTick ||
      !pos(d.states)
    )
      throw new RangeError('Invalid stochastic magic demand');
    ids.add(d.id);
    prior = d.releaseTick;
    horizon = Math.max(horizon, d.deadlineTick);
    demandTotal += d.states;
    if (!Number.isSafeInteger(demandTotal) || demandTotal > 512)
      throw new RangeError('Stochastic magic demand exceeds work budget');
    return {
      id: d.id,
      releaseTick: d.releaseTick,
      deadlineTick: d.deadlineTick,
      states: d.states,
      prefix: demandTotal,
    };
  });
  const eventCount = first > horizon ? 0n : (BigInt(horizon) - BigInt(first)) / BigInt(period) + 1n;
  if (eventCount > 256n) throw new RangeError('Factory attempt horizon exceeds work budget');
  const events = new Map<number, { released: number; required: number; attempt: boolean }>();
  const event = (tick: number) => {
    let e = events.get(tick);
    if (e === undefined) {
      e = { released: 0, required: 0, attempt: false };
      events.set(tick, e);
    }
    return e;
  };
  for (const d of rows) {
    event(d.releaseTick).released += d.states;
    const a = event(d.deadlineTick);
    a.required = Math.max(a.required, d.prefix);
  }
  for (let i = 0n; i < eventCount; i++) {
    event(Number(BigInt(first) + i * BigInt(period))).attempt = true;
  }
  const check = (v: bigint) => {
    if (v.toString(2).length > bits)
      throw new RangeError('Stochastic magic integer budget exceeded');
    return v;
  };
  const { periodDen, weights } = distribution(check);
  if (
    weights.length !== F + 1 ||
    weights.some((w) => w < 0n) ||
    weights.reduce((s, w) => s + w, 0n) !== periodDen
  )
    throw new Error('Periodic acceptance census mismatch');
  const stride = B + 1;
  let states = new Map<number, bigint>([[initialStored, 1n]]),
    den = 1n,
    released = 0,
    transitions = 0,
    peak = 1,
    failed = 0n;
  const deadlines = [];
  for (const [tick, e] of [...events].sort((a, b) => a[0] - b[0])) {
    released += e.released;
    const w = e.attempt ? weights : [1n];
    if (e.attempt) {
      den = check(den * periodDen);
      failed = check(failed * periodDen);
    }
    const next = new Map<number, bigint>();
    let newlyFailed = 0n;
    for (const [key, mass] of states) {
      const done = Math.floor(key / stride),
        stock = key % stride;
      for (const [k, weight] of w.entries()) {
        if (weight === 0n) continue;
        if (transitions === maxTransitions)
          throw new RangeError('Stochastic magic transition budget exceeded');
        transitions++;
        const available = stock + k,
          completed = Math.min(released, done + available),
          remaining = Math.min(B, available - (completed - done)),
          v = check(mass * weight);
        if (completed < e.required) {
          newlyFailed = check(newlyFailed + v);
          continue;
        }
        const code = completed * stride + remaining;
        if (!next.has(code) && next.size === maxDpStates)
          throw new RangeError('Stochastic magic state budget exceeded');
        next.set(code, check((next.get(code) ?? 0n) + v));
      }
    }
    states = next;
    peak = Math.max(peak, states.size);
    failed = check(failed + newlyFailed);
    if (e.required > 0)
      deadlines.push({
        tick,
        requiredPrefixStates: e.required,
        firstMissProbability: { numerator: newlyFailed.toString(), denominator: den.toString() },
        survivalProbability: { numerator: (den - failed).toString(), denominator: den.toString() },
      });
  }
  const success = check([...states.values()].reduce((s, w) => s + w, 0n));
  if (
    success + failed !== den ||
    [...states.keys()].some((key) => Math.floor(key / stride) !== demandTotal)
  )
    throw new Error('Stochastic magic probability conservation failed');
  return {
    modelDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId,
          F,
          first,
          period,
          ...acceptanceIdentity,
          B,
          initialStored,
          demands: rows,
          tn,
          td,
        }),
      )
      .digest('hex'),
    probabilityAllDeadlines: { numerator: success.toString(), denominator: den.toString() },
    probabilityMiss: { numerator: failed.toString(), denominator: den.toString() },
    eligible: success * BigInt(td) >= BigInt(tn) * den,
    attemptPeriods: Number(eventCount),
    totalFactoryAttempts: (eventCount * BigInt(F)).toString(),
    deadlineEvidence: deadlines,
    peakDpStates: peak,
    dpTransitions: transitions,
    scope,
  };
}

/** Legacy IID factory cohort: preserve the exact binomial path and digest. */
export function evaluateProbabilisticMagicSupply(r: ProbabilisticMagicSupplyRequest) {
  const F = r.factories,
    p = r.acceptanceNumerator,
    q = r.acceptanceDenominator;
  if (!nonneg(p) || !pos(q) || p > q)
    throw new RangeError('Invalid bounded stochastic supply trace');
  return evaluatePeriodicMagicSupply(
    r,
    F,
    { p, q },
    (check) => {
      const P = BigInt(p),
        Q = BigInt(q),
        periodDen = check(Q ** BigInt(F)),
        weights: bigint[] = [];
      let binomial = 1n;
      for (let k = 0; k <= F; k++) {
        weights.push(check(binomial * P ** BigInt(k) * (Q - P) ** BigInt(F - k)));
        if (k < F) binomial = (binomial * BigInt(F - k)) / BigInt(k + 1);
      }
      return { periodDen, weights };
    },
    'declared-independent-acceptance-periodic-fifo',
  );
}

/** Heterogeneous independent Bernoulli factories per common period. Exact
 * Poisson-binomial convolution feeds the identical FIFO deadline ledger. */
export function evaluateHeterogeneousProbabilisticMagicSupply(
  input: HeterogeneousProbabilisticMagicSupplyRequest,
) {
  const r = structuredClone(input),
    F = r.factoryAcceptances.length;
  if (!pos(F) || F > 32 || !pos(r.maxIntegerBits) || r.maxIntegerBits > 65536)
    throw new RangeError('Invalid bounded heterogeneous factory cohort');
  const fractions = r.factoryAcceptances.map((x) =>
    parseExactProbabilityFraction(x.numerator, x.denominator, r.maxIntegerBits),
  );
  return evaluatePeriodicMagicSupply(
    r,
    F,
    { factoryAcceptances: fractions.map(serializeExactProbability) },
    (check) => {
      let periodDen = 1n,
        weights = [1n];
      for (const f of fractions) {
        const next = Array<bigint>(weights.length + 1).fill(0n);
        for (const [i, w] of weights.entries()) {
          next[i] = check(next[i]! + w * (f.q - f.p));
          next[i + 1] = check(next[i + 1]! + w * f.p);
        }
        periodDen = check(periodDen * f.q);
        weights = next;
      }
      return { periodDen, weights };
    },
    'declared-heterogeneous-independent-acceptance-periodic-fifo',
  );
}
