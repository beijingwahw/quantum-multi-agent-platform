import { isDeepStrictEqual } from 'node:util';
import {
  simulateHeraldCalibration,
  type SimulatedHeraldCalibrationRequest,
} from './simulated-herald-calibration.js';
import {
  certifyQutritMagicAcceptanceConfidence,
  type QutritMagicAcceptanceConfidenceRequest,
} from './qutrit-magic-acceptance-confidence.js';
export interface SimulatedQutritMagicSupplyRequest {
  readonly calibration: SimulatedHeraldCalibrationRequest;
  readonly factoryAcceptanceProfileId: string;
  readonly supply: QutritMagicAcceptanceConfidenceRequest['supply'];
}
/** Full declared seeded factory acceptance simulation to exact confidence
 * and typed qutrit stochastic cohort proof; no caller replacement counts. */
export function simulateQutritMagicSupply(input: SimulatedQutritMagicSupplyRequest) {
  const r = structuredClone(input),
    scope =
      'deterministic-simulated-qutrit-factory-acceptance-to-conditional-typed-deadline-proof' as const;
  if (
    r.calibration.profiles.length !== 1 ||
    r.calibration.profiles[0]?.checkId !== r.factoryAcceptanceProfileId ||
    r.calibration.contextId !== r.supply.contextId
  )
    throw new RangeError('Mismatched simulated qutrit acceptance population');
  const sim = simulateHeraldCalibration(r.calibration);
  if (sim.evidence === null || sim.evidence.confidence.certificate === null)
    return { status: 'calibration-withheld' as const, scope, certificate: null };
  const supply = certifyQutritMagicAcceptanceConfidence({
    calibration: sim.evidence.confidenceRequest,
    factoryAcceptanceProfileId: r.factoryAcceptanceProfileId,
    supply: r.supply,
  });
  if (supply.certificate === null)
    return { status: 'supply-proof-withheld' as const, scope, certificate: null };
  if (!isDeepStrictEqual(sim.evidence.confidence.certificate, supply.certificate.rateConfidence))
    throw new Error('Simulated qutrit acceptance confidence population mismatch');
  return {
    status: supply.status,
    scope,
    certificate: {
      simulation: sim.evidence,
      supply: supply.certificate,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
