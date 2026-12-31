import { isDeepStrictEqual } from 'node:util';
import {
  optimizeCertifiedQuotaIsingBudgeted,
  type BudgetedCertifiedQuotaIsingRequest,
} from './budgeted-certified-quota-ising.js';

export type BudgetedCertifiedQuotaIsingReport = Awaited<
  ReturnType<typeof optimizeCertifiedQuotaIsingBudgeted>
>;

/** Deterministic full simulator replay: independently reruns the finite
 * seeded optimizer, not just digest verification. A separate declared
 * replay work budget is mandatory; no hardware provenance is inferred. */
export async function verifyBudgetedQuotaIsingReplay(
  request: BudgetedCertifiedQuotaIsingRequest,
  claimed: BudgetedCertifiedQuotaIsingReport,
  maxReplayWork: number,
  replaySignal?: AbortSignal,
) {
  if (!Number.isSafeInteger(maxReplayWork) || maxReplayWork < 1 || maxReplayWork > 100000000)
    throw new RangeError('Invalid bounded quota simulator replay work');
  const scope =
    'deterministic-full-seeded-simulator-replay-not-independent-hardware-authentication' as const;
  if (claimed.status !== 'complete' || claimed.finalEvidence === null)
    return { status: 'unproved-claimed-artifact' as const, scope, evidence: null };
  // The original signal is not part of historical circuit/optimizer identity.
  // Replay only uses the explicitly supplied current cancellation signal.
  const { signal: _historical, ...cfg } = request.optimizer;
  const replay = await optimizeCertifiedQuotaIsingBudgeted({
    ...request,
    maxTotalSimulatorWork: Math.min(request.maxTotalSimulatorWork, maxReplayWork),
    optimizer: { ...cfg, ...(replaySignal === undefined ? {} : { signal: replaySignal }) },
  });
  if (replay.status !== 'complete' || replay.finalEvidence === null)
    return { status: 'replay-withheld' as const, scope, reason: replay.status, evidence: null };
  const optimizerMatches = isDeepStrictEqual(claimed.optimizer, replay.optimizer);
  const finalMatches = isDeepStrictEqual(claimed.finalEvidence, replay.finalEvidence);
  if (!optimizerMatches || !finalMatches || !isDeepStrictEqual(claimed, replay))
    return {
      status: 'artifact-mismatch' as const,
      scope,
      optimizerMatches,
      finalMatches,
      evidence: null,
    };
  return {
    status: 'verified' as const,
    scope,
    evidence: {
      executionId: replay.finalEvidence.executionId,
      sourceRoundedModelDigest: replay.finalEvidence.sourceRoundedModelDigest,
      evaluationsReplayed: replay.optimizer.actualEvaluations,
      shotsReplayed: replay.optimizer.chargedShots,
      finalShotsReplayed: replay.finalEvidence.shots,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
