import { createHash } from 'node:crypto';
import {
  exactProbability,
  addExactProbability,
  conditionalExactProbability,
  serializeExactProbability,
  type ExactProbability as P,
} from './exact-probability.js';
/** Declared two-sector passage budget, inspired by arXiv:2612.39931v1 Eq.16–17.
 * This is interval arithmetic for a model, not a scattering simulator or a
 * measured emitter specification. Accepted-sector correctness need not equal
 * unfiltered correctness. */
export interface PassageProbability {
  readonly numerator: number;
  readonly denominator: number;
}
export interface PassageInterval {
  readonly lower: PassageProbability;
  readonly upper: PassageProbability;
}
export interface PhotonicPassageBudgetRequest {
  readonly contextId: string;
  readonly incoherentPassages: readonly PassageInterval[];
  readonly dependence: 'independent' | 'unknown';
  readonly coherentCorrectness: PassageInterval;
  readonly incoherentCorrectness: PassageInterval;
  readonly filter?: {
    readonly coherentTransmission: PassageInterval;
    readonly incoherentTransmission: PassageInterval;
    readonly acceptedCoherentCorrectness: PassageInterval;
    readonly acceptedIncoherentCorrectness: PassageInterval;
  };
  readonly baselineCorrectness: PassageProbability;
  readonly minimumDelivery: PassageProbability;
  readonly maxRationalBits: number;
}
type I = readonly [P, P];
const cmp = (a: P, b: P) => a.p * b.q - b.p * a.q;
const zero: P = { p: 0n, q: 1n },
  one: P = { p: 1n, q: 1n };
const endpoints = (values: P[]): I => {
  if (values.length === 0) throw new Error('Empty interval census');
  let lo = values[0]!,
    hi = lo;
  for (const v of values) {
    if (cmp(v, lo) < 0n) lo = v;
    if (cmp(v, hi) > 0n) hi = v;
  }
  return [lo, hi];
};
const ser = (i: I) => ({
  lower: serializeExactProbability(i[0]),
  upper: serializeExactProbability(i[1]),
});
export function evaluatePhotonicPassageBudget(r: PhotonicPassageBudgetRequest) {
  const { contextId, incoherentPassages, dependence, filter, maxRationalBits: bits } = r;
  const rawDependence: unknown = dependence;
  if (
    typeof contextId !== 'string' ||
    !contextId.trim() ||
    !Array.isArray(incoherentPassages) ||
    incoherentPassages.length > 256 ||
    !Number.isSafeInteger(bits) ||
    bits < 1 ||
    bits > 65536 ||
    (rawDependence !== 'independent' && rawDependence !== 'unknown')
  )
    throw new RangeError('Invalid bounded passage model');
  const parse = (p: PassageProbability) => {
    const raw: unknown = p;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(p.numerator) ||
      !Number.isSafeInteger(p.denominator)
    )
      throw new RangeError('Invalid passage probability');
    return exactProbability(BigInt(p.numerator), BigInt(p.denominator), bits);
  };
  const interval = (i: PassageInterval): I => {
    const raw: unknown = i;
    if (raw === null || typeof raw !== 'object') throw new RangeError('Missing passage interval');
    const a = parse(i.lower),
      b = parse(i.upper);
    if (cmp(a, b) > 0n) throw new RangeError('Reversed passage interval');
    return [a, b];
  };
  const mul = (a: P, b: P) => exactProbability(a.p * b.p, a.q * b.q, bits);
  const add = (a: P, b: P) => addExactProbability(a, b, bits);
  const not = (a: P) => exactProbability(a.q - a.p, a.q, bits);
  const unionUpper = (a: P, b: P) => (a.p * b.q + b.p * a.q >= a.q * b.q ? one : add(a, b));
  const passages = Array.from(incoherentPassages, interval);
  const a = interval(r.coherentCorrectness),
    b = interval(r.incoherentCorrectness);
  const baseline = parse(r.baselineCorrectness),
    minDelivery = parse(r.minimumDelivery);
  let W: I;
  if (dependence === 'independent') {
    let keepLow = one,
      keepHigh = one;
    for (const [lo, hi] of passages) {
      keepLow = mul(keepLow, not(hi));
      keepHigh = mul(keepHigh, not(lo));
    }
    W = [not(keepHigh), not(keepLow)];
  } else {
    let lo = zero,
      hi = zero;
    for (const [l, h] of passages) {
      if (cmp(l, lo) > 0n) lo = l;
      hi = unionUpper(hi, h);
    }
    W = [lo, hi];
  }
  const evaluate = (ta: I, tb: I, ca: I, cb: I) => {
    const deliveries: P[] = [],
      successes: P[] = [],
      conditional: P[] = [],
      inc: P[] = [];
    // Every corner bounds each multiaffine expectation and linear-fractional
    // conditional ratio. Zero-denominator corners never certify delivery.
    for (const w of W)
      for (const x of ta)
        for (const y of tb)
          for (const c of ca)
            for (const d of cb) {
              const cMass = mul(not(w), x),
                iMass = mul(w, y);
              const delivery = add(cMass, iMass),
                success = add(mul(cMass, c), mul(iMass, d));
              deliveries.push(delivery);
              successes.push(success);
              const s = conditionalExactProbability(success, delivery, bits),
                i = conditionalExactProbability(iMass, delivery, bits);
              if (s !== null && i !== null) {
                conditional.push(s);
                inc.push(i);
              }
            }
    const del = endpoints(deliveries),
      correct = endpoints(successes),
      cond = conditional.length === 0 ? null : endpoints(conditional);
    return {
      delivery: ser(del),
      correctAndDelivered: ser(correct),
      conditionalCorrectness: cond === null ? null : ser(cond),
      conditionalIncoherence: inc.length === 0 ? null : ser(endpoints(inc)),
      conditionalDefinedThroughout: del[0].p > 0n,
      status:
        cond !== null &&
        del[0].p > 0n &&
        cmp(del[0], minDelivery) >= 0n &&
        cmp(cond[0], baseline) > 0n
          ? ('strict-model-margin' as const)
          : cond === null || del[0].p === 0n
            ? ('undefined-delivery-possible' as const)
            : cmp(del[0], minDelivery) < 0n
              ? ('delivery-not-certified' as const)
              : ('strict-margin-not-certified' as const),
    };
  };
  const all: I = [one, one];
  const rawFilter: unknown = filter;
  if (rawFilter !== undefined && (rawFilter === null || typeof rawFilter !== 'object'))
    throw new RangeError('Invalid filter declaration');
  const filteredIntervals =
    filter === undefined
      ? null
      : ([
          interval(filter.coherentTransmission),
          interval(filter.incoherentTransmission),
          interval(filter.acceptedCoherentCorrectness),
          interval(filter.acceptedIncoherentCorrectness),
        ] as const);
  const f = filteredIntervals === null ? null : evaluate(...filteredIntervals);
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          contextId,
          dependence,
          passages: passages.map(ser),
          coherent: ser(a),
          incoherent: ser(b),
          baseline: serializeExactProbability(baseline),
          minimumDelivery: serializeExactProbability(minDelivery),
          filter: filteredIntervals?.map(ser) ?? null,
        }),
      )
      .digest('hex'),
    dependence,
    anyIncoherence: ser(W),
    unfiltered: evaluate(all, all, a, b),
    filtered: f,
    scope: 'declared-two-sector-model' as const,
  };
}
