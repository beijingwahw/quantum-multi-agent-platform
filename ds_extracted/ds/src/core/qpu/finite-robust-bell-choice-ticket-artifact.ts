import { createHash } from 'node:crypto';
import {
  optimizeFiniteObliviousRobustBellGame,
  type FiniteObliviousRobustBellGameRequest,
} from '../../research/finite-oblivious-robust-bell-game.js';
import { verifyFiniteObliviousRobustBellGame } from '../../research/finite-oblivious-robust-bell-game-replay.js';
export interface FiniteRobustBellChoiceTicketArtifactRequest {
  readonly game: FiniteObliviousRobustBellGameRequest;
  readonly maximumTicketDenominator: number;
}
const gcd = (a: bigint, b: bigint) => {
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
};
/** Materialize the independently verified selected rational mixture as
 * contiguous integer ticket intervals, without drawing a random ticket
 * or submitting a physical Bell action. */
export function compileFiniteRobustBellChoiceTicketArtifact(
  input: FiniteRobustBellChoiceTicketArtifactRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-Bell-chosen-mixture-integer-ticket-artifact' as const;
  if (
    !Number.isSafeInteger(r.maximumTicketDenominator) ||
    r.maximumTicketDenominator < 1 ||
    r.maximumTicketDenominator > 1000000
  )
    throw new RangeError('Invalid finite Bell ticket denominator cap');
  const proof = optimizeFiniteObliviousRobustBellGame(r.game),
    replay = verifyFiniteObliviousRobustBellGame(r.game, proof);
  if (!proof.certificate || !replay.certificate)
    return { status: 'finite-Bell-ticket-game-proof-withheld' as const, scope, certificate: null };
  const probabilities = replay.certificate.selectedActionProbabilities;
  let denominator = 1n;
  for (const x of probabilities) {
    const d = BigInt(x.denominator);
    denominator = (denominator / gcd(denominator, d)) * d;
    if (denominator > BigInt(r.maximumTicketDenominator))
      return {
        status: 'finite-Bell-ticket-denominator-withheld' as const,
        scope,
        certificate: null,
      };
  }
  let start = 0n;
  const ranges = [];
  for (const [i, x] of probabilities.entries()) {
    const count = BigInt(x.numerator) * (denominator / BigInt(x.denominator));
    if (count === 0n) continue;
    const action = r.game.actions[i]!,
      ticks = BigInt(action.ticks),
      q = BigInt(action.physicalQubits),
      volume = ticks * q;
    if (
      ticks > BigInt(r.game.maximumTicks) ||
      q > BigInt(r.game.maximumPhysicalQubits) ||
      volume > BigInt(r.game.maximumQubitTicks)
    )
      throw new Error('Verified selected ticket contains a hard-resource violation');
    ranges.push({
      actionId: action.id,
      startInclusive: Number(start),
      endExclusive: Number(start + count),
      ticks: action.ticks,
      physicalQubits: action.physicalQubits,
      qubitTicks: String(volume),
    });
    start += count;
  }
  if (start !== denominator) throw new Error('Verified exact ticket population not complete');
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, replay.certificate, Number(denominator), ranges]))
    .digest('hex');
  return {
    status: 'compiled-verified-finite-robust-Bell-ticket-artifact' as const,
    scope,
    certificate: {
      proof,
      independentReplay: replay,
      ticketDenominator: Number(denominator),
      ranges,
      selectedWorstScenarioGuarantee: replay.certificate.selectedWorstScenarioGuarantee,
      artifactDigest,
      scenarioCanObserveTicket: r.game.scenarioSelection === 'can-observe-random-ticket',
      randomTicketDrawn: false as const,
      pathwiseBellDeliveryEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
