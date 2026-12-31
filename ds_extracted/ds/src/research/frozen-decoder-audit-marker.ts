/** QEDO simulation-only marker: freeze syndrome-only candidate sets before
 * revealing a fault, then use that fault solely for membership and decoded
 * logical failure classification. Discrete independent tickets are in (0,1]
 * so rounding cannot increase the continuous marking probability. */
import {
  prepareDecoderFoundMassAudit,
  type DecoderAuditModel,
  type DecoderAuditPlan,
} from './decoder-found-mass-audit.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
import { certifyDiscreteDecoderMarkerMass } from './discrete-decoder-marker-mass.js';
type Ticket = { readonly numerator: string; readonly denominator: string };
export interface SimulatedDecoderAuditShot {
  readonly configuration: readonly string[];
  readonly prediction: 0 | 1;
  /** Independent uniform ticket j/D for integer j in [1,D]. */
  readonly ticket: Ticket;
}
export function freezeDecoderAuditMarker(
  model: DecoderAuditModel,
  plans: readonly DecoderAuditPlan[],
  maxConfigurations: number,
) {
  // Copies precede receipt of any actual fault configuration. The returned
  // report is a separate copy; mutation by the caller cannot affect marking.
  const frozen = structuredClone(model),
    snapshot = structuredClone(plans);
  const artifact = prepareDecoderFoundMassAudit(frozen, snapshot, maxConfigurations);
  const groups = frozen.groups.map((g) => new Map(g.outcomes.map((o) => [o.id, o])));
  const lookup = new Map(
    artifact.rows.map((r) => [r.syndrome, { ...r, members: new Set(r.configurations) }]),
  );
  const planDigest = artifact.planDigest;
  function mark(shot: SimulatedDecoderAuditShot) {
    const prediction: unknown = shot.prediction;
    if (prediction !== 0 && prediction !== 1) throw new RangeError('Invalid decoder prediction');
    const ticket = parseExactProbabilityFraction(
      shot.ticket.numerator,
      shot.ticket.denominator,
      64,
    );
    if (ticket.p === 0n) throw new RangeError('Independent random ticket must be in (0,1]');
    if (shot.configuration.length !== groups.length)
      throw new RangeError('Actual fault configuration has wrong length');
    let syndrome = 0n,
      logical = 0;
    for (const [i, id] of shot.configuration.entries()) {
      const o = groups[i]!.get(id);
      if (!o) throw new RangeError('Actual fault configuration contains unknown outcome');
      if (BigInt(o.probability.numerator) === 0n)
        throw new RangeError('Impossible actual observation under declared fault model');
      syndrome ^= BigInt('0b' + (o.syndrome || '0'));
      logical ^= o.logical;
    }
    const key =
      frozen.syndromeBits === 0 ? '' : syndrome.toString(2).padStart(frozen.syndromeBits, '0');
    const row = lookup.get(key);
    if (row && row.prediction !== prediction)
      throw new RangeError('Decoder prediction contradicts frozen plan');
    const failure = logical !== prediction;
    const found = !!row && row.members.has(JSON.stringify(shot.configuration));
    let marked = false;
    if (failure && found) {
      const threshold = parseExactProbabilityFraction(
        row.failureMarkProbability.numerator,
        row.failureMarkProbability.denominator,
        frozen.maxRationalBits,
      );
      marked = ticket.p * threshold.q <= threshold.p * ticket.q;
    }
    return {
      planDigest,
      syndrome: key,
      failure,
      found,
      marked,
      scope: 'declared-simulated-fault-frozen-plan-independent-ticket' as const,
    };
  }
  function discreteTicketMass(ticketBits: number) {
    return certifyDiscreteDecoderMarkerMass(
      artifact.rows.map((row) => ({
        faultMass: row.foundMass[row.prediction === 0 ? 1 : 0],
        markThreshold: row.failureMarkProbability,
      })),
      ticketBits,
      frozen.maxRationalBits,
    );
  }
  return { artifact: structuredClone(artifact), mark, discreteTicketMass };
}
