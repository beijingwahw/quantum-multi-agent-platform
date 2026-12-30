import { type CertifiedMagicRotationLoweringRequest } from './certified-magic-rotation-lowering.js';
import { prepareCertifiedMagicBatchDemand } from './certified-magic-batch-demand.js';
import {
  certifyConfidentRmCohortAdmission,
  type ConfidentRmCohortAdmissionRequest,
} from './confident-rm-cohort-admission.js';

export interface CertifiedMagicRmConfidenceAdmissionRequest {
  readonly lowering: CertifiedMagicRotationLoweringRequest;
  readonly cohort: Omit<ConfidentRmCohortAdmissionRequest, 'contextId' | 'periodTicks' | 'demands'>;
  readonly maxTotalWork: number;
}

/** Bind verified symbolic compiler demand to simultaneous per-factory
 * confidence certificates and a separate future ideal operation bound.
 * No observation, independence or calibration of real hardware is inferred. */
export function certifyMagicRmConfidenceAdmission(
  input: CertifiedMagicRmConfidenceAdmissionRequest,
) {
  const r = structuredClone(input),
    F = r.lowering.supply.factories;
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(F, 1, 32) ||
    r.cohort.factoryCalibration.length !== F ||
    !safe(r.maxTotalWork, 1, 200000000) ||
    !safe(r.cohort.maxTotalConfidenceWork, 1, 100000000) ||
    !safe(r.cohort.maxTransitions, 1, 10000000)
  )
    throw new RangeError('Invalid bounded symbolic RM confidence admission');
  const reservedWork =
    r.lowering.maxTotalWork + r.cohort.maxTotalConfidenceWork + r.cohort.maxTransitions;
  const scope =
    'verified-symbolic-demand-conditional-rm-confidence-future-operational-bound-not-hardware-calibration' as const;
  const prepared = prepareCertifiedMagicBatchDemand(
    r.lowering,
    reservedWork,
    r.maxTotalWork,
    'certified-confident-rm:',
  );
  if (prepared.status === 'work-budget-exhausted')
    return { status: prepared.status, scope, reservedWork, lowering: null, cohort: null };
  const lowering = prepared.lowering;
  if (
    prepared.status === 'no-magic-demand' ||
    prepared.status === 'symbolic-magic-demand-not-certified'
  )
    return { status: prepared.status, scope, reservedWork, lowering, cohort: null };
  const cohort = certifyConfidentRmCohortAdmission({
    ...r.cohort,
    contextId: r.lowering.supply.contextId,
    periodTicks: r.lowering.supply.factoryPeriodCycles,
    demands: prepared.demands,
  });
  if (cohort.certificate === null)
    return { status: 'cohort-confidence-withheld' as const, scope, reservedWork, lowering, cohort };
  return {
    status: cohort.certificate.eligible
      ? ('declared-symbolic-rm-confidence-admitted' as const)
      : ('declared-symbolic-rm-confidence-not-admitted' as const),
    scope,
    reservedWork,
    lowering,
    cohort,
    boundMagicDemandIds: prepared.boundMagicDemandIds,
    simultaneousConfidenceLower: cohort.certificate.simultaneousConfidenceLower,
    conditionalFutureDeadlinesAndNoConsumedErrorLower:
      cohort.certificate.conditionalFutureDeadlinesAndNoConsumedErrorLower,
    quantumAdvantageClaimAllowed: false as const,
  };
}
