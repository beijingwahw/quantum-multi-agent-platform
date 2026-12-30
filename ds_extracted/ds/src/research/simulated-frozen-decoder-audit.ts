import { createHash } from 'node:crypto';
import { mulberry32 } from '../utils/rng.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import { freezeDecoderAuditMarker } from './frozen-decoder-audit-marker.js';
import type { DecoderAuditModel, DecoderAuditPlan } from './decoder-found-mass-audit.js';
import {
  boundDecoderAuditSimultaneousConfidence,
  type DecoderAuditSimultaneousConfidenceRequest,
} from './decoder-audit-simultaneous-confidence.js';

export interface SimulatedFrozenDecoderAuditRequest {
  readonly model: DecoderAuditModel;
  /** A frozen prediction for every syndrome; found lists may be incomplete. */
  readonly plans: readonly DecoderAuditPlan[];
  readonly maxConfigurations: number;
  readonly attemptedShots: number;
  readonly faultSeed: number;
  readonly markerSeed: number;
  readonly ticketBits: number;
  readonly maxRandomWords: number;
  readonly confidence: Omit<
    DecoderAuditSimultaneousConfidenceRequest,
    'planDigest' | 'samplingModel' | 'attemptedShots' | 'failures' | 'markedFailures'
  >;
}

/** Actual bounded deterministic local simulation of a frozen QEDO marker.
 * Draw categorical faults via exact integer rejection sampling, use a
 * separate marker ticket stream, record every shot and condition confidence
 * on the declared simulated IID model. No physical independence is inferred. */
export function simulateFrozenDecoderAudit(input: SimulatedFrozenDecoderAuditRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(r.model.syndromeBits, 0, 12) ||
    r.plans.length !== 2 ** r.model.syndromeBits ||
    !safe(r.attemptedShots, 1, 2048) ||
    !safe(r.faultSeed, 0, 0xffffffff) ||
    !safe(r.markerSeed, 0, 0xffffffff) ||
    r.faultSeed === r.markerSeed ||
    !safe(r.ticketBits, 8, 32) ||
    !safe(r.maxRandomWords, 1, 10000000) ||
    r.attemptedShots * r.model.groups.length > 100000
  )
    throw new RangeError('Invalid bounded full frozen decoder simulation');
  const marker = freezeDecoderAuditMarker(r.model, r.plans, r.maxConfigurations);
  const predictions = new Map(marker.artifact.rows.map((x) => [x.syndrome, x.prediction]));
  const gcd = (a: bigint, b: bigint) => {
    while (b !== 0n) [a, b] = [b, a % b];
    return a;
  };
  const groups = r.model.groups.map((group) => {
    const outcomes = [...group.outcomes]
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
      .map((e) => ({
        ...e,
        p: parseExactProbabilityFraction(
          e.probability.numerator,
          e.probability.denominator,
          r.model.maxRationalBits,
        ),
      }));
    let den = 1n;
    for (const e of outcomes) {
      den = (den / gcd(den, e.p.q)) * e.p.q;
      if (den.toString(2).length > 4096)
        throw new RangeError('Decoder categorical draw rational budget exceeded');
    }
    const weights = outcomes.map((e) => e.p.p * (den / e.p.q));
    if (weights.reduce((s, v) => s + v, 0n) !== den)
      throw new Error('Declared categorical draw mass mismatch');
    return { den, outcomes, weights };
  });
  const scope =
    'deterministic-frozen-plan-categorical-simulator-conditional-confidence-not-device-authentication' as const;
  const faultRng = mulberry32(r.faultSeed),
    markerRng = mulberry32(r.markerSeed);
  let words = 0,
    rejections = 0;
  class DrawBudget extends Error {}
  function drawBelow(bound: bigint, rng: () => number) {
    if (bound === 1n) return 0n;
    const bits = (bound - 1n).toString(2).length,
      parts = Math.ceil(bits / 32),
      mask = (1n << BigInt(bits)) - 1n;
    for (;;) {
      if (parts > r.maxRandomWords - words) throw new DrawBudget();
      let v = 0n;
      for (let i = 0; i < parts; i++) {
        v = (v << 32n) | BigInt(Math.floor(rng() * 0x100000000));
        words++;
      }
      v &= mask;
      if (v < bound) return v;
      rejections++;
    }
  }
  let failures = 0,
    markedFailures = 0;
  const digest = createHash('sha256'),
    ticketDen = 1n << BigInt(r.ticketBits);
  try {
    for (let shot = 0; shot < r.attemptedShots; shot++) {
      const config: string[] = [];
      let syndrome = 0n;
      for (const g of groups) {
        let ticket = drawBelow(g.den, faultRng),
          selected = -1;
        for (const [i, w] of g.weights.entries()) {
          if (ticket < w) {
            selected = i;
            break;
          }
          ticket -= w;
        }
        if (selected === -1) throw new Error('Categorical sampler selection invariant');
        const o = g.outcomes[selected]!;
        config.push(o.id);
        syndrome ^= BigInt('0b' + (o.syndrome || '0'));
      }
      const key =
          r.model.syndromeBits === 0
            ? ''
            : syndrome.toString(2).padStart(r.model.syndromeBits, '0'),
        prediction = predictions.get(key);
      if (prediction === undefined) throw new Error('Frozen prediction population incomplete');
      const ticket = {
        numerator: (drawBelow(ticketDen, markerRng) + 1n).toString(),
        denominator: ticketDen.toString(),
      };
      const e = marker.mark({ configuration: config, prediction, ticket });
      if (e.failure) failures++;
      if (e.marked) markedFailures++;
      digest.update(
        JSON.stringify([shot, config, prediction, ticket, e.failure, e.found, e.marked]),
      );
      digest.update('\n');
    }
  } catch (error) {
    if (error instanceof DrawBudget)
      return { status: 'sampling-work-budget-exhausted' as const, scope, evidence: null };
    throw error;
  }
  const recordDigest = digest.digest('hex');
  const confidence = boundDecoderAuditSimultaneousConfidence({
    ...r.confidence,
    planDigest: marker.artifact.planDigest,
    samplingModel: 'fixed-iid-simulated-faults-frozen-plan',
    attemptedShots: r.attemptedShots,
    failures,
    markedFailures,
  });
  return {
    status:
      confidence.certificate === null
        ? ('simulated-counts-confidence-withheld' as const)
        : ('simulated-audit-certified-under-declared-model' as const),
    scope,
    evidence: {
      planDigest: marker.artifact.planDigest,
      modelDigest: marker.artifact.modelDigest,
      recordDigest,
      faultSeed: r.faultSeed,
      markerSeed: r.markerSeed,
      attemptedShots: r.attemptedShots,
      failures,
      markedFailures,
      randomWords: words,
      rejections,
      exactFoundMassOptimalFailureLower: marker.artifact.optimalLogicalFailureLowerBound,
      confidence,
      evidenceOrigin: 'simulated' as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
