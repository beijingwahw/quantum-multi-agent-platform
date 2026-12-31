import { isDeepStrictEqual } from 'node:util';
import {
  simulateFrozenDecoderAudit,
  type SimulatedFrozenDecoderAuditRequest,
} from './simulated-frozen-decoder-audit.js';

export type SimulatedFrozenDecoderAuditReport = ReturnType<typeof simulateFrozenDecoderAudit>;

/** Re-run the bounded deterministic categorical and ticket streams from the
 * original frozen model/plan. A supplied digest alone is not sufficient.
 * Separate replay random-word budget, no hardware or independence attestation. */
export function verifySimulatedFrozenDecoderAuditReplay(
  request: SimulatedFrozenDecoderAuditRequest,
  claimed: SimulatedFrozenDecoderAuditReport,
  maxReplayRandomWords: number,
) {
  if (
    !Number.isSafeInteger(maxReplayRandomWords) ||
    maxReplayRandomWords < 1 ||
    maxReplayRandomWords > 10000000
  )
    throw new RangeError('Invalid bounded decoder audit replay budget');
  const scope =
    'deterministic-frozen-decoder-simulator-replay-not-physical-authentication' as const;
  if (claimed.evidence === null)
    return { status: 'unproved-claimed-audit' as const, scope, evidence: null };
  const replay = simulateFrozenDecoderAudit({
    ...request,
    maxRandomWords: Math.min(request.maxRandomWords, maxReplayRandomWords),
  });
  if (replay.evidence === null)
    return {
      status: 'audit-replay-withheld' as const,
      scope,
      reason: replay.status,
      evidence: null,
    };
  if (!isDeepStrictEqual(claimed, replay))
    return { status: 'audit-artifact-mismatch' as const, scope, evidence: null };
  return {
    status: 'verified' as const,
    scope,
    evidence: {
      modelDigest: replay.evidence.modelDigest,
      planDigest: replay.evidence.planDigest,
      recordDigest: replay.evidence.recordDigest,
      shotsReplayed: replay.evidence.attemptedShots,
      failures: replay.evidence.failures,
      markedFailures: replay.evidence.markedFailures,
      confidence: replay.evidence.confidence,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
