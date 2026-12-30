import { createHash } from 'node:crypto';
import {
  createBoundedDecoderDraws,
  DecoderDrawBudget,
  drawFrozenCategorical,
  prepareFrozenCategoricalGroups,
} from './frozen-categorical-draws.js';
import {
  freezeMultiSectorDecoderAudit,
  type MultiSectorAuditModel,
  type MultiSectorAuditPlan,
} from './multi-sector-decoder-audit.js';
import {
  boundDecoderAuditSimultaneousConfidence,
  type DecoderAuditSimultaneousConfidenceRequest,
} from './decoder-audit-simultaneous-confidence.js';

export interface SimulatedMultiSectorDecoderAuditRequest {
  readonly model: MultiSectorAuditModel;
  /** A frozen prediction for every syndrome; found lists may be incomplete. */
  readonly plans: readonly MultiSectorAuditPlan[];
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
export function simulateMultiSectorDecoderAudit(input: SimulatedMultiSectorDecoderAuditRequest) {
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
  const marker = freezeMultiSectorDecoderAudit(r.model, r.plans, r.maxConfigurations);
  const predictions = new Map(marker.rows.map((x) => [x.syndrome, x.prediction]));
  const groups = prepareFrozenCategoricalGroups(r.model);
  const scope =
    'deterministic-multi-sector-frozen-plan-categorical-simulator-conditional-confidence-not-device-authentication' as const;
  const draws = createBoundedDecoderDraws(r.faultSeed, r.markerSeed, r.maxRandomWords);
  let failures = 0,
    markedFailures = 0;
  const digest = createHash('sha256'),
    ticketDen = 1n << BigInt(r.ticketBits);
  try {
    for (let shot = 0; shot < r.attemptedShots; shot++) {
      const config: string[] = [];
      let syndrome = 0n;
      for (const g of groups) {
        const o = drawFrozenCategorical(g, draws.drawFault);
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
        numerator: (draws.drawMarker(ticketDen) + 1n).toString(),
        denominator: ticketDen.toString(),
      };
      const e = marker.mark(config, prediction, ticket);
      if (e.failure) failures++;
      if (e.marked) markedFailures++;
      digest.update(
        JSON.stringify([shot, config, prediction, ticket, e.sector, e.failure, e.marked]),
      );
      digest.update('\n');
    }
  } catch (error) {
    if (error instanceof DecoderDrawBudget)
      return { status: 'sampling-work-budget-exhausted' as const, scope, evidence: null };
    throw error;
  }
  const recordDigest = digest.digest('hex');
  const confidence = boundDecoderAuditSimultaneousConfidence({
    ...r.confidence,
    planDigest: marker.planDigest,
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
      planDigest: marker.planDigest,
      modelDigest: marker.modelDigest,
      recordDigest,
      faultSeed: r.faultSeed,
      markerSeed: r.markerSeed,
      attemptedShots: r.attemptedShots,
      failures,
      markedFailures,
      randomWords: draws.words,
      rejections: draws.rejections,
      exactFoundUnionOptimalFailureLower: marker.foundUnionMapLossLowerBound,
      idealContinuousTicketMarkedLower: marker.expectedMarkedLowerBound,
      confidence,
      evidenceOrigin: 'simulated' as const,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
