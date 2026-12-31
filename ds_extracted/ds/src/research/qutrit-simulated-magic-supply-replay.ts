import { isDeepStrictEqual } from 'node:util';
import {
  simulateQutritMagicSupply,
  type SimulatedQutritMagicSupplyRequest,
} from './simulated-qutrit-magic-supply.js';
export type SimulatedQutritMagicSupplyReport = ReturnType<typeof simulateQutritMagicSupply>;
export interface QutritMagicSupplyReplayBudget {
  readonly maxRandomWords: number;
  readonly maxConfidenceWork: number;
  readonly maxSupplyTransitions: number;
}
/** Complete replay from the unchanged digest-bound calibration and supply
 * request. Refuse smaller replay ceilings before regenerating evidence. */
export function verifySimulatedQutritMagicSupplyReplay(
  request: SimulatedQutritMagicSupplyRequest,
  claimed: SimulatedQutritMagicSupplyReport,
  budget: QutritMagicSupplyReplayBudget,
) {
  const safe = (v: number, hi: number) => Number.isSafeInteger(v) && v >= 1 && v <= hi;
  if (
    !safe(budget.maxRandomWords, 10000000) ||
    !safe(budget.maxConfidenceWork, 5000000) ||
    !safe(budget.maxSupplyTransitions, 10000000)
  )
    throw new RangeError('Invalid bounded qutrit magic supply replay budget');
  const scope =
    'deterministic-simulated-typed-qutrit-magic-supply-full-evidence-replay-not-device-authentication' as const;
  if (claimed.certificate === null)
    return { status: 'unproved-claimed-supply' as const, scope, certificate: null };
  if (
    budget.maxRandomWords < request.calibration.maxRandomWords ||
    budget.maxConfidenceWork < request.calibration.maxWork ||
    budget.maxSupplyTransitions < request.supply.maxTotalTransitions
  )
    return { status: 'replay-budget-insufficient' as const, scope, certificate: null };
  const replay = simulateQutritMagicSupply(request);
  if (replay.certificate === null)
    return { status: 'replay-withheld' as const, scope, certificate: null };
  if (!isDeepStrictEqual(replay, claimed))
    return { status: 'simulation-artifact-mismatch' as const, scope, certificate: null };
  return {
    status: 'verified' as const,
    scope,
    certificate: {
      recordDigest: replay.certificate.simulation.recordDigest,
      typedDemandDigest: replay.certificate.supply.supply.typedDemandDigest,
      selectedFactories: replay.certificate.supply.supply.selected?.factories ?? null,
      confidence: replay.certificate.supply.simultaneousConfidenceLower,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
