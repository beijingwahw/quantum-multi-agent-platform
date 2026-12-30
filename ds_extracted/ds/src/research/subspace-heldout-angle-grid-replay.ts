import { isDeepStrictEqual } from 'node:util';
import {
  certifySubspaceHeldoutAngleGridConfidence,
  type SubspaceHeldoutAngleGridConfidenceRequest,
} from './subspace-heldout-angle-grid-confidence.js';
export type SubspaceHeldoutAngleGridReport = ReturnType<
  typeof certifySubspaceHeldoutAngleGridConfidence
>;
export interface SubspaceHeldoutReplayBudget {
  readonly maxTrainingEvaluationsPerOrder: number;
  readonly maxStructuralWork: number;
  readonly maxStructuralStates: number;
  readonly maxStructuralTransitions: number;
  readonly maxHeldoutRandomWords: number;
  readonly maxConfidenceWork: number;
}
/** Replay the exact original declared finite training and heldout shot
 * request, preserving every digest-bound budget and candidate identity. */
export function verifySubspaceHeldoutAngleGridReplay(
  request: SubspaceHeldoutAngleGridConfidenceRequest,
  claimed: SubspaceHeldoutAngleGridReport,
  budget: SubspaceHeldoutReplayBudget,
) {
  const safe = (v: number, hi: number) => Number.isSafeInteger(v) && v >= 1 && v <= hi;
  if (
    !safe(budget.maxTrainingEvaluationsPerOrder, 256) ||
    !safe(budget.maxStructuralWork, 20000000) ||
    !safe(budget.maxStructuralStates, 200000) ||
    !safe(budget.maxStructuralTransitions, 1000000) ||
    !safe(budget.maxHeldoutRandomWords, 10000000) ||
    !safe(budget.maxConfidenceWork, 5000000)
  )
    throw new RangeError('Invalid bounded heldout angle grid replay budget');
  const scope =
    'deterministic-full-finite-angle-training-heldout-confidence-replay-not-hardware-authentication' as const;
  if (claimed.certificate === null)
    return { status: 'unproved-claimed-heldout-confidence' as const, scope, certificate: null };
  const h = request.heldout;
  if (
    budget.maxTrainingEvaluationsPerOrder < h.maxEvaluationsPerOrder ||
    budget.maxStructuralWork < h.maxWork ||
    budget.maxStructuralStates < h.maxStates ||
    budget.maxStructuralTransitions < h.maxTransitions ||
    budget.maxHeldoutRandomWords < h.maxHeldoutRandomWords ||
    budget.maxConfidenceWork < request.maxWork
  )
    return { status: 'replay-budget-insufficient' as const, scope, certificate: null };
  const replay = certifySubspaceHeldoutAngleGridConfidence(request);
  if (replay.certificate === null)
    return { status: 'replay-withheld' as const, scope, certificate: null };
  if (!isDeepStrictEqual(replay, claimed))
    return { status: 'heldout-artifact-mismatch' as const, scope, certificate: null };
  return {
    status: 'verified' as const,
    scope,
    certificate: {
      modelDigest: replay.certificate.modelDigest,
      trainingDigest: replay.certificate.trainingDigest,
      heldoutRecordDigest: replay.certificate.heldoutRecordDigest,
      simultaneousConfidenceLower: replay.certificate.simultaneousConfidenceLower,
      positiveDifferenceCorroborated: replay.certificate.positiveDifferenceCorroborated,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
