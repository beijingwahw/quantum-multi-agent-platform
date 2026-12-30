import { isDeepStrictEqual } from 'node:util';
import {
  simulateHeraldCalibration,
  type SimulatedHeraldCalibrationRequest,
} from './simulated-herald-calibration.js';
import {
  certifyConfidenceBoundSyndromeDeadline,
  type ConfidenceBoundSyndromeDeadlineRequest,
} from './confidence-bound-syndrome-deadline.js';
export interface SimulatedConfidenceSyndromeDeadlineRequest {
  readonly calibration: SimulatedHeraldCalibrationRequest;
  readonly schedule: ConfidenceBoundSyndromeDeadlineRequest['schedule'];
  readonly buffers: ConfidenceBoundSyndromeDeadlineRequest['buffers'];
}
/** End-to-end actual seeded profile simulation, exact simultaneous confidence,
 * and declared monotone network deadline proof. The generated population
 * counts, never caller-declared replacements, drive the admission. */
export function simulateConfidenceSyndromeDeadline(
  input: SimulatedConfidenceSyndromeDeadlineRequest,
) {
  const r = structuredClone(input),
    scope =
      'end-to-end-deterministic-herald-simulation-conditional-confidence-deadline-proof-not-device-validation' as const;
  const simulated = simulateHeraldCalibration(r.calibration);
  if (simulated.evidence === null || simulated.evidence.confidence.certificate === null)
    return { status: 'calibration-withheld' as const, scope, certificate: null };
  const deadline = certifyConfidenceBoundSyndromeDeadline({
    confidence: simulated.evidence.confidenceRequest,
    schedule: r.schedule,
    buffers: r.buffers,
  });
  if (deadline.certificate === null)
    return { status: 'deadline-proof-withheld' as const, scope, certificate: null };
  if (
    !isDeepStrictEqual(
      simulated.evidence.confidence.certificate,
      deadline.certificate.rateConfidence,
    )
  )
    throw new Error('Simulation confidence population identity mismatch');
  return {
    status: 'certified-simulated-conditional-deadline' as const,
    scope,
    certificate: {
      simulation: simulated.evidence,
      deadline: deadline.certificate,
      meetsDeclaredTarget: deadline.certificate.meetsDeclaredTarget,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
