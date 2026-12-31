import {
  evaluateCssFiniteStochasticSingleShotMemory,
  type CssFiniteStochasticSingleShotMemoryRequest,
} from './css-finite-stochastic-single-shot-memory.js';
import { verifyCssFiniteStochasticSingleShotMemory } from './css-finite-stochastic-single-shot-memory-replay.js';
import { parseExactProbabilityFraction } from './exact-probability.js';
export interface CssFiniteMemoryPrefixHorizonRequest {
  readonly memory: CssFiniteStochasticSingleShotMemoryRequest;
  readonly targetFailure: { readonly numerator: string; readonly denominator: string };
  readonly maxReplayTransitions: number;
}
/** Largest proven prefix within the explicitly evaluated finite horizon
 * whose latent first-passage terminal-failure probability stays below cap. */
export function certifyCssFiniteMemoryPrefixHorizon(input: CssFiniteMemoryPrefixHorizonRequest) {
  const r = structuredClone(input),
    scope =
      'finite-replayed-first-passage-terminal-failure-prefix-horizon-not-extrapolation' as const;
  const target = parseExactProbabilityFraction(
    r.targetFailure.numerator,
    r.targetFailure.denominator,
    r.memory.maxIntegerBits,
  );
  const p = evaluateCssFiniteStochasticSingleShotMemory(r.memory);
  if (p.certificate === null)
    return { status: 'memory-reference-withheld' as const, scope, certificate: null };
  if (
    verifyCssFiniteStochasticSingleShotMemory(r.memory, p, r.maxReplayTransitions).certificate ===
    null
  )
    return { status: 'memory-replay-withheld' as const, scope, certificate: null };
  let admitted = 0,
    previous = { p: 0n, q: 1n },
    firstViolation: {
      round: number;
      probability: { numerator: string; denominator: string };
    } | null = null;
  for (const row of p.certificate.rounds) {
    const f = parseExactProbabilityFraction(
      row.firstPassageTerminalFailure.numerator,
      row.firstPassageTerminalFailure.denominator,
      r.memory.maxIntegerBits,
    );
    if (f.p * previous.q < previous.p * f.q)
      throw new Error('First-passage distribution must be monotonic');
    previous = f;
    if (f.p * target.q <= target.p * f.q) {
      if (firstViolation !== null)
        throw new Error('First-passage prefix admission is not monotonic');
      admitted = row.round;
    } else firstViolation ??= { round: row.round, probability: row.firstPassageTerminalFailure };
  }
  return {
    status: 'certified-finite-prefix' as const,
    scope,
    certificate: {
      modelDigest: p.certificate.modelDigest,
      maximumAdmittedPrefix: admitted,
      evaluatedRounds: r.memory.rounds,
      firstViolation,
      boundaryObserved: firstViolation !== null,
      familyThresholdClaimAllowed: false as const,
    },
  };
}
