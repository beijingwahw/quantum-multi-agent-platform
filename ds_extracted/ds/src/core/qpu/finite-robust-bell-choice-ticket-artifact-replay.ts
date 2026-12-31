import { createHash } from 'node:crypto';
import { verifyFiniteObliviousRobustBellGame } from '../../research/finite-oblivious-robust-bell-game-replay.js';
import type {
  FiniteRobustBellChoiceTicketArtifactRequest,
  compileFiniteRobustBellChoiceTicketArtifact,
} from './finite-robust-bell-choice-ticket-artifact.js';
export type FiniteRobustBellChoiceTicketArtifactReport = ReturnType<
  typeof compileFiniteRobustBellChoiceTicketArtifact
>;
export function verifyFiniteRobustBellChoiceTicketArtifact(
  input: FiniteRobustBellChoiceTicketArtifactRequest,
  claimed: FiniteRobustBellChoiceTicketArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    if (
      !Number.isSafeInteger(r.maximumTicketDenominator) ||
      r.maximumTicketDenominator < 1 ||
      r.maximumTicketDenominator > 1000000
    )
      return mismatch('Original ticket denominator cap invalid');
    const replay = verifyFiniteObliviousRobustBellGame(r.game, c.proof);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.independentReplay))
      return mismatch('Original minimax action distribution did not replay');
    const probability = replay.certificate.selectedActionProbabilities;
    const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b)),
      denominator = probability.reduce(
        (s, v) => (s * BigInt(v.denominator)) / gcd(s, BigInt(v.denominator)),
        1n,
      );
    if (
      denominator > BigInt(r.maximumTicketDenominator) ||
      c.ticketDenominator !== Number(denominator)
    )
      return mismatch('Original exact ticket denominator differs');
    let position = 0n;
    const ranges = [];
    for (const [i, p] of probability.entries()) {
      const tickets = BigInt(p.numerator) * (denominator / BigInt(p.denominator));
      if (tickets === 0n) continue;
      const action = r.game.actions[i]!,
        volume = BigInt(action.ticks) * BigInt(action.physicalQubits);
      if (
        action.ticks > r.game.maximumTicks ||
        action.physicalQubits > r.game.maximumPhysicalQubits ||
        volume > BigInt(r.game.maximumQubitTicks)
      )
        return mismatch('Original selected ticket branch violates hard resource cap');
      ranges.push({
        actionId: action.id,
        startInclusive: Number(position),
        endExclusive: Number(position + tickets),
        ticks: action.ticks,
        physicalQubits: action.physicalQubits,
        qubitTicks: String(volume),
      });
      position += tickets;
    }
    if (position !== denominator)
      return mismatch('Original ticket intervals do not cover exact integer population');
    const digest = createHash('sha256')
      .update(JSON.stringify([r, replay.certificate, Number(denominator), ranges]))
      .digest('hex');
    if (
      !Object.is(p.status, 'compiled-verified-finite-robust-Bell-ticket-artifact') ||
      !Object.is(p.scope, 'finite-declared-Bell-chosen-mixture-integer-ticket-artifact') ||
      JSON.stringify([
        c.ranges,
        c.selectedWorstScenarioGuarantee,
        c.artifactDigest,
        c.scenarioCanObserveTicket,
        c.randomTicketDrawn,
        c.pathwiseBellDeliveryEstablished,
        c.hardwareExecuted,
      ]) !==
        JSON.stringify([
          ranges,
          replay.certificate.selectedWorstScenarioGuarantee,
          digest,
          r.game.scenarioSelection === 'can-observe-random-ticket',
          false,
          false,
          false,
        ])
    )
      return mismatch('Original exact ticket distribution or declared success scope differs');
    return {
      status: 'verified-finite-robust-Bell-ticket-artifact' as const,
      certificate: {
        ticketDenominator: Number(denominator),
        ranges,
        selectedWorstScenarioGuarantee: replay.certificate.selectedWorstScenarioGuarantee,
        artifactDigest: digest,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
/** Resolve an externally supplied integer ticket to its original action,
 * only after independent artifact verification; no RNG or action dispatch. */
export function resolveVerifiedFiniteRobustBellTicket(
  input: FiniteRobustBellChoiceTicketArtifactRequest,
  claimed: FiniteRobustBellChoiceTicketArtifactReport,
  ticket: number,
) {
  const replay = verifyFiniteRobustBellChoiceTicketArtifact(input, claimed);
  if (!replay.certificate)
    return { status: 'original-Bell-ticket-proof-withheld' as const, certificate: null };
  if (!Number.isSafeInteger(ticket) || ticket < 0 || ticket >= replay.certificate.ticketDenominator)
    throw new RangeError('Original Bell ticket outside declared exact population');
  const action = replay.certificate.ranges.find(
    (x) => ticket >= x.startInclusive && ticket < x.endExclusive,
  );
  if (!action) throw new Error('Original independent exact ticket range missing');
  return {
    status: 'resolved-declared-Bell-ticket-action' as const,
    certificate: {
      action,
      ticket,
      artifactDigest: replay.certificate.artifactDigest,
      physicalActionDispatched: false as const,
    },
  };
}
