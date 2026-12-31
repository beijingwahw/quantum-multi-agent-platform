import {
  evaluateCssFiniteJointFaultMemory,
  type CssFiniteJointFaultMemoryRequest,
} from './css-finite-joint-fault-memory.js';
import { verifyCssFiniteJointFaultMemory } from './css-finite-joint-fault-memory-replay.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface CssFiniteJointMemoryPrefixHorizonRequest {
  readonly memory: CssFiniteJointFaultMemoryRequest;
  readonly targetFailure: { readonly numerator: string; readonly denominator: string };
  readonly maxReplayTransitions: number;
}
/** Independently replay the declared stationary or nonstationary joint
 * law and report only the largest evaluated first-passage safe prefix. */
export function certifyCssFiniteJointMemoryPrefixHorizon(
  input: CssFiniteJointMemoryPrefixHorizonRequest,
) {
  const r = structuredClone(input),
    scope =
      'finite-chronological-joint-memory-first-passage-prefix-horizon-not-extrapolated-lifetime' as const;
  const target = parseExactProbabilityFraction(
      r.targetFailure.numerator,
      r.targetFailure.denominator,
      r.memory.memory.maxIntegerBits,
    ),
    p = evaluateCssFiniteJointFaultMemory(r.memory);
  if (
    p.certificate === null ||
    verifyCssFiniteJointFaultMemory(r.memory, p, r.maxReplayTransitions).certificate === null
  )
    return { status: 'joint-memory-proof-withheld' as const, scope, certificate: null };
  let admitted = 0,
    prior = { p: 0n, q: 1n },
    firstFailure: {
      round: number;
      probability: { numerator: string; denominator: string };
    } | null = null;
  for (const row of p.certificate.rounds) {
    const f = parseExactProbabilityFraction(
      row.firstPassageTerminalFailure.numerator,
      row.firstPassageTerminalFailure.denominator,
      r.memory.memory.maxIntegerBits,
    );
    if (f.p * prior.q < prior.p * f.q)
      throw new Error('Nonmonotonic joint first-passage distribution');
    prior = f;
    if (f.p * target.q <= target.p * f.q) {
      if (firstFailure !== null) throw new Error('Nonmonotonic joint first-passage admission');
      admitted = row.round;
    } else firstFailure ??= { round: row.round, probability: row.firstPassageTerminalFailure };
  }
  return {
    status: 'certified-finite-prefix' as const,
    scope,
    certificate: {
      modelDigest: p.certificate.modelDigest,
      roundDistributionDigests: p.certificate.roundDistributionDigests,
      maximumAdmittedPrefix: admitted,
      evaluatedRounds: r.memory.memory.rounds,
      firstFailure,
      boundaryObserved: firstFailure !== null,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
