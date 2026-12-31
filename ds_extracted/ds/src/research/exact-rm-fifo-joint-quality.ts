import {
  certifyHeterogeneousRmDeadlineQuality,
  type HeterogeneousRmDeadlineQualityRequest,
} from './heterogeneous-rm-deadline-quality.js';
import {
  exactProbability,
  parseExactProbabilityFraction,
  serializeExactProbability,
} from './exact-probability.js';

export interface ExactRmFifoJointQualityRequest extends HeterogeneousRmDeadlineQualityRequest {
  readonly maxJointStates: number;
  readonly maxJointTransitions: number;
}

/** Small exact independent-reference FIFO census with quality labels.
 * Simultaneous accepted outputs enter in manifest factory order, existing
 * stock first; overflow discards newest. An erroneous consumed state is
 * absorbing joint failure. No physical errors beyond ideal RM15 are inferred. */
export function evaluateExactRmFifoJointQuality(input: ExactRmFifoJointQualityRequest) {
  const r = structuredClone(input);
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.factoryInputProfiles.length, 1, 6) ||
    !safe(r.bufferCapacity, 0, 12) ||
    !safe(r.maxJointStates, 1, 100000) ||
    !safe(r.maxJointTransitions, 1, 5000000)
  )
    throw new RangeError('Invalid bounded exact FIFO quality census');
  const conservative = certifyHeterogeneousRmDeadlineQuality(r);
  const total = conservative.consumedStates,
    bits = r.maxIntegerBits;
  const scope =
    'exact-ideal-independent-rm15-fifo-quality-census-declared-factory-order-not-physical-fault-model' as const;
  if (total > 32 || conservative.supply.attemptPeriods > 32)
    return { status: 'joint-census-budget-exhausted' as const, scope, proof: null };
  const check = (v: bigint) => {
    if (v < 0n || v.toString(2).length > bits)
      throw new RangeError('FIFO quality integer budget exceeded');
    return v;
  };
  let periodDen = 1n,
    arrival = new Map<string, bigint>([['', 1n]]);
  for (const f of conservative.factories) {
    const a = parseExactProbabilityFraction(f.acceptance.numerator, f.acceptance.denominator, bits),
      e = parseExactProbabilityFraction(
        f.conditionalLogicalError.numerator,
        f.conditionalLogicalError.denominator,
        bits,
      );
    const den = check(a.q * e.q);
    const categories: Array<[string, bigint]> = [
      ['', check((a.q - a.p) * e.q)],
      ['0', check(a.p * (e.q - e.p))],
      ['1', check(a.p * e.p)],
    ];
    const next = new Map<string, bigint>();
    for (const [word, mass] of arrival)
      for (const [suffix, weight] of categories) {
        if (weight === 0n) continue;
        const k = word + suffix;
        next.set(k, check((next.get(k) ?? 0n) + mass * weight));
      }
    periodDen = check(periodDen * den);
    arrival = next;
  }
  if ([...arrival.values()].reduce((s, v) => s + v, 0n) !== periodDen)
    throw new Error('RM period quality probability mass mismatch');
  const events = new Map<number, { released: number; required: number; attempt: boolean }>();
  const event = (tick: number) => {
    const old = events.get(tick);
    if (old !== undefined) return old;
    const e = { released: 0, required: 0, attempt: false };
    events.set(tick, e);
    return e;
  };
  let prefix = 0;
  for (const d of r.demands) {
    prefix += d.states;
    event(d.releaseTick).released += d.states;
    const end = event(d.deadlineTick);
    end.required = Math.max(end.required, prefix);
  }
  for (let i = 0; i < conservative.supply.attemptPeriods; i++)
    event(Number(BigInt(r.firstAttemptTick) + BigInt(i) * BigInt(r.periodTicks))).attempt = true;
  type State = { done: number; stock: string; mass: bigint };
  let live = new Map<string, State>([['0:', { done: 0, stock: '', mass: 1n }]]),
    den = 1n,
    failed = 0n,
    released = 0,
    transitions = 0,
    peak = 1;
  for (const [, e] of [...events].sort(([a], [b]) => a - b)) {
    released += e.released;
    const period = e.attempt ? arrival : new Map([['', 1n]]);
    if (e.attempt) {
      den = check(den * periodDen);
      failed = check(failed * periodDen);
    }
    const next = new Map<string, State>();
    for (const state of live.values())
      for (const [word, w] of period) {
        if (transitions === r.maxJointTransitions)
          return { status: 'joint-census-budget-exhausted' as const, scope, proof: null };
        transitions++;
        const mass = check(state.mass * w),
          available = state.stock + word,
          consume = Math.min(available.length, released - state.done),
          done = state.done + consume;
        if (available.slice(0, consume).includes('1') || done < e.required) {
          failed = check(failed + mass);
          continue;
        }
        const stock = available.slice(consume, consume + r.bufferCapacity),
          key = done + ':' + stock,
          old = next.get(key);
        if (old === undefined && next.size === r.maxJointStates)
          return { status: 'joint-census-budget-exhausted' as const, scope, proof: null };
        next.set(key, { done, stock, mass: check((old?.mass ?? 0n) + mass) });
      }
    live = next;
    peak = Math.max(peak, live.size);
  }
  const success = check([...live.values()].reduce((s, v) => s + v.mass, 0n));
  if (success + failed !== den || [...live.values()].some((s) => s.done !== total))
    throw new Error('RM quality joint mass conservation mismatch');
  const exact = exactProbability(success, den, bits);
  const lower = parseExactProbabilityFraction(
    conservative.probabilityDeadlinesAndNoConsumedLogicalErrorLower.numerator,
    conservative.probabilityDeadlinesAndNoConsumedLogicalErrorLower.denominator,
    bits,
  );
  const deadline = parseExactProbabilityFraction(
    conservative.supply.probabilityAllDeadlines.numerator,
    conservative.supply.probabilityAllDeadlines.denominator,
    bits,
  );
  if (exact.p * lower.q < lower.p * exact.q || exact.p * deadline.q > deadline.p * exact.q)
    throw new Error('Exact FIFO quality contradicts independent deadline/union bound');
  const threshold = parseExactProbabilityFraction(
    r.minimumJointSuccess.numerator,
    r.minimumJointSuccess.denominator,
    bits,
  );
  return {
    status: 'exact-joint-census' as const,
    scope,
    proof: {
      qualityModelDigest: conservative.qualityModelDigest,
      probabilityDeadlinesAndNoConsumedLogicalError: serializeExactProbability(exact),
      probabilityJointFailure: serializeExactProbability(
        exactProbability(den - success, den, bits),
      ),
      acceptanceOnly: conservative.supply.probabilityAllDeadlines,
      conservativeLower: conservative.probabilityDeadlinesAndNoConsumedLogicalErrorLower,
      declaredFactoryOrder: r.factoryInputProfiles.map((_, i) => i),
      peak,
      transitions,
      eligible: conservative.supply.eligible && exact.p * threshold.q >= threshold.p * exact.q,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
