import { compileFixedIntervalGlobalCapacityGuardedCliffordT } from './fixed-interval-global-capacity-guarded-clifford-t-compile.js';
import {
  verifyExactGuardedCliffordTWireArtifact,
  type FixedIntervalGuardedCliffordTScheduleReport,
} from './fixed-interval-guarded-clifford-t-schedule-replay.js';
import type { FixedIntervalGlobalCapacityGuardedCliffordTScheduleRequest } from './fixed-interval-global-capacity-guarded-clifford-t-schedule.js';
/** Reconstruct the original higher-order compiled artifact, then use the
 * shared independent per-wire timing and typed magic-population proof. */
export function verifyFixedIntervalGlobalCapacityGuardedCliffordTSchedule(
  input: FixedIntervalGlobalCapacityGuardedCliffordTScheduleRequest,
  claimed: FixedIntervalGuardedCliffordTScheduleReport,
  maxReplayGates: number,
) {
  const r = structuredClone(input),
    scope = 'independent-compiled-wire-DAG-timing-and-typed-magic-demand-replay' as const;
  if (claimed.status !== 'scheduled-exact')
    return { status: 'claimed-schedule-withheld' as const, scope, certificate: null };
  const source = compileFixedIntervalGlobalCapacityGuardedCliffordT(r);
  if (source.certificate === null)
    return { status: 'original-compilation-withheld' as const, scope, certificate: null };
  return verifyExactGuardedCliffordTWireArtifact(source.certificate, r, claimed, maxReplayGates);
}
