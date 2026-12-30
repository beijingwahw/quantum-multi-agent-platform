import { isDeepStrictEqual } from 'node:util';
import {
  simulateConfidenceSyndromeDeadline,
  type SimulatedConfidenceSyndromeDeadlineRequest,
} from './simulated-confidence-syndrome-deadline.js';
export type SimulatedSyndromeDeadlineReport = ReturnType<typeof simulateConfidenceSyndromeDeadline>;
export interface SimulatedSyndromeReplayBudget {
  readonly maxRandomWords: number;
  readonly maxConfidenceWork: number;
  readonly maxDeadlineWork: number;
}
/** Independently replay the original full declared request without changing
 * any digest-bound budgets. A replay budget below an original declared
 * bound is conservatively refused before any simulation. */
export function verifySimulatedSyndromeDeadlineReplay(
  request: SimulatedConfidenceSyndromeDeadlineRequest,
  claimed: SimulatedSyndromeDeadlineReport,
  budget: SimulatedSyndromeReplayBudget,
) {
  const safe = (v: number, hi: number) => Number.isSafeInteger(v) && v >= 1 && v <= hi;
  if (
    !safe(budget.maxRandomWords, 10000000) ||
    !safe(budget.maxConfidenceWork, 5000000) ||
    !safe(budget.maxDeadlineWork, 2000000)
  )
    throw new RangeError('Invalid bounded simulated syndrome deadline replay budget');
  const scope =
    'deterministic-simulated-syndrome-deadline-full-request-replay-not-physical-authentication' as const;
  if (claimed.certificate === null)
    return { status: 'unproved-claimed-simulation' as const, scope, certificate: null };
  if (
    budget.maxRandomWords < request.calibration.maxRandomWords ||
    budget.maxConfidenceWork < request.calibration.maxWork ||
    budget.maxDeadlineWork < request.schedule.maxWork
  )
    return { status: 'replay-budget-insufficient' as const, scope, certificate: null };
  const replay = simulateConfidenceSyndromeDeadline(request);
  if (replay.certificate === null)
    return { status: 'replay-withheld' as const, scope, certificate: null };
  if (!isDeepStrictEqual(replay, claimed))
    return { status: 'simulation-artifact-mismatch' as const, scope, certificate: null };
  return {
    status: 'verified' as const,
    scope,
    certificate: {
      recordDigest: replay.certificate.simulation.recordDigest,
      calibrationRequestDigest: replay.certificate.simulation.requestDigest,
      deadlineRequestDigest: replay.certificate.deadline.requestDigest,
      simultaneousConfidenceLower: replay.certificate.deadline.simultaneousConfidenceLower,
      meetsDeclaredTarget: replay.certificate.meetsDeclaredTarget,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
