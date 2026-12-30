import {
  compileFixedIntervalGlobalCapacityGuardedCliffordT,
  type FixedIntervalGlobalCapacityGuardedCliffordTCompileRequest,
} from './fixed-interval-global-capacity-guarded-clifford-t-compile.js';
import {
  scheduleExactGuardedCliffordTWireArtifact,
  type GuardedWireSchedulePolicy,
} from './fixed-interval-guarded-clifford-t-schedule.js';
export interface FixedIntervalGlobalCapacityGuardedCliffordTScheduleRequest
  extends FixedIntervalGlobalCapacityGuardedCliffordTCompileRequest, GuardedWireSchedulePolicy {}
/** Actual higher-order global guarded Clifford+T gate artifact enters the
 * same exact per-wire critical-path and typed magic-demand scheduler. */
export function scheduleFixedIntervalGlobalCapacityGuardedCliffordT(
  input: FixedIntervalGlobalCapacityGuardedCliffordTScheduleRequest,
) {
  const p = compileFixedIntervalGlobalCapacityGuardedCliffordT(input);
  if (p.certificate === null)
    return {
      scope: 'exact-declared-duration-compiled-Clifford-T-wire-DAG-earliest-schedule' as const,
      quantumAdvantageClaimAllowed: false as const,
      status: 'compilation-withheld' as const,
      certificate: null,
    };
  return scheduleExactGuardedCliffordTWireArtifact(p.certificate, input);
}
