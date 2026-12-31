import { createHash } from 'node:crypto';
import {
  createBoundedDecoderDraws,
  DecoderDrawBudget,
  drawFrozenCategorical,
  prepareFrozenCategoricalGroups,
} from './frozen-categorical-draws.js';
import { freezeDecoderAuditMarker } from './frozen-decoder-audit-marker.js';
import {
  freezeRegionalBinaryDecoderAudit,
  type RegionalBinaryDecoderAuditPlan,
} from './regional-binary-decoder-audit.js';
import type { SimulatedFrozenDecoderAuditRequest } from './simulated-frozen-decoder-audit.js';
import { boundDecoderAuditSimultaneousConfidence } from './decoder-audit-simultaneous-confidence.js';

export interface SimulatedRegionalDecoderComparisonRequest extends Omit<
  SimulatedFrozenDecoderAuditRequest,
  'plans'
> {
  readonly plans: readonly RegionalBinaryDecoderAuditPlan[];
}
/** Compare the frozen main and regional markers on the very same faults and
 * tickets. A regional mark may add a mark but cannot revoke a main mark. */
export function simulateRegionalDecoderComparison(
  input: SimulatedRegionalDecoderComparisonRequest,
) {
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
    throw new RangeError('Invalid bounded full regional decoder comparison');
  const main = freezeDecoderAuditMarker(r.model, r.plans, r.maxConfigurations);
  const regional = freezeRegionalBinaryDecoderAudit(r.model, r.plans, r.maxConfigurations);
  if (main.artifact.modelDigest !== regional.modelDigest)
    throw new Error('Regional model identity mismatch');
  const predictions = new Map(main.artifact.rows.map((x) => [x.syndrome, x.prediction]));
  const groups = prepareFrozenCategoricalGroups(r.model),
    draws = createBoundedDecoderDraws(r.faultSeed, r.markerSeed, r.maxRandomWords);
  const ticketDen = 1n << BigInt(r.ticketBits),
    digest = createHash('sha256');
  const scope =
    'paired-deterministic-regional-mark-comparison-conditional-confidence-not-device-authentication' as const;
  let failures = 0,
    mainMarks = 0,
    regionalMarks = 0,
    addedMarks = 0;
  try {
    for (let shot = 0; shot < r.attemptedShots; shot++) {
      const configuration: string[] = [];
      let syndrome = 0n;
      for (const g of groups) {
        const o = drawFrozenCategorical(g, draws.drawFault);
        configuration.push(o.id);
        syndrome ^= BigInt('0b' + (o.syndrome || '0'));
      }
      const key =
        r.model.syndromeBits === 0 ? '' : syndrome.toString(2).padStart(r.model.syndromeBits, '0');
      const prediction = predictions.get(key);
      if (prediction === undefined) throw new Error('Frozen prediction population incomplete');
      const ticket = {
        numerator: (draws.drawMarker(ticketDen) + 1n).toString(),
        denominator: ticketDen.toString(),
      };
      const m = main.mark({ configuration, prediction, ticket }),
        v = regional.mark(configuration, prediction, ticket);
      if (m.failure !== v.failure || (m.marked && !v.marked))
        throw new Error('Regional marker changed a main paired outcome');
      if (m.failure) failures++;
      if (m.marked) mainMarks++;
      if (v.marked) regionalMarks++;
      if (v.marked && !m.marked) addedMarks++;
      digest.update(
        JSON.stringify([shot, configuration, prediction, ticket, m.failure, m.marked, v.marked]),
      );
      digest.update('\n');
    }
  } catch (e) {
    if (e instanceof DecoderDrawBudget)
      return { status: 'sampling-work-budget-exhausted' as const, scope, evidence: null };
    throw e;
  }
  if (regionalMarks - mainMarks !== addedMarks)
    throw new Error('Paired marker count invariant violated');
  const confidence = boundDecoderAuditSimultaneousConfidence({
    ...r.confidence,
    planDigest: regional.planDigest,
    samplingModel: 'fixed-iid-simulated-faults-frozen-plan',
    attemptedShots: r.attemptedShots,
    failures,
    markedFailures: regionalMarks,
  });
  return {
    status:
      confidence.certificate === null
        ? ('simulated-counts-confidence-withheld' as const)
        : ('simulated-comparison-complete' as const),
    scope,
    evidence: {
      modelDigest: regional.modelDigest,
      mainPlanDigest: main.artifact.planDigest,
      regionalPlanDigest: regional.planDigest,
      recordDigest: digest.digest('hex'),
      attemptedShots: r.attemptedShots,
      failures,
      mainMarks,
      regionalMarks,
      addedMarks,
      randomWords: draws.words,
      exactMainTicketMass: main.discreteTicketMass(r.ticketBits),
      exactRegionalTicketMass: regional.discreteTicketMass(r.ticketBits),
      regionalConfidence: confidence,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
