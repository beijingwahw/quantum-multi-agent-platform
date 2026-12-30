import {
  certifyMagicRotationLowering,
  type CertifiedMagicRotationLoweringRequest,
} from './certified-magic-rotation-lowering.js';
import {
  certifyHeterogeneousRmDeadlineQuality,
  type HeterogeneousRmDeadlineQualityRequest,
} from './heterogeneous-rm-deadline-quality.js';

export interface CertifiedMagicRmAdmissionRequest {
  readonly lowering: CertifiedMagicRotationLoweringRequest;
  readonly cohort: Omit<
    HeterogeneousRmDeadlineQualityRequest,
    'contextId' | 'periodTicks' | 'demands'
  >;
  readonly maxTotalWork: number;
}

/** Join exact symbolic compiler batch demand to heterogeneous ideal RM15
 * deadline and consumed-state quality evidence. Batch inputs must exist at
 * batch start. The conditional logical-error bound is not a circuit-fault model. */
export function prepareCertifiedMagicRmDemand(
  input: CertifiedMagicRmAdmissionRequest,
  additionalWork = 0,
) {
  const r = structuredClone(input),
    F = r.lowering.supply.factories;
  if (
    !Number.isSafeInteger(additionalWork) ||
    additionalWork < 0 ||
    additionalWork > 200000000 ||
    !Number.isSafeInteger(r.maxTotalWork) ||
    r.maxTotalWork < 1 ||
    r.maxTotalWork > 200000000 ||
    !Number.isSafeInteger(F) ||
    F < 1 ||
    F > 32 ||
    r.cohort.factoryInputProfiles.length !== F ||
    !Number.isSafeInteger(r.cohort.maxTransitions) ||
    r.cohort.maxTransitions < 1 ||
    r.cohort.maxTransitions > 10000000
  )
    throw new RangeError('Invalid bounded symbolic RM magic cohort admission');
  // RM15 reference explicitly caps each independent factory convolution at 100000 transitions.
  const reservedWork =
    r.lowering.maxTotalWork + r.cohort.maxTransitions + F * 100000 + additionalWork;
  const scope =
    'verified-symbolic-batch-demands-ideal-heterogeneous-rm15-joint-admission-not-physical-circuit' as const;
  if (reservedWork > r.maxTotalWork)
    return {
      status: 'work-budget-exhausted' as const,
      scope,
      reservedWork,
      lowering: null,
      cohort: null,
    };
  const lowering = certifyMagicRotationLowering(r.lowering);
  if (lowering.status === 'no-magic-demand')
    return {
      status: 'no-magic-demand' as const,
      scope,
      reservedWork,
      lowering,
      cohort: null,
      probabilityDeadlinesAndNoConsumedLogicalErrorLower: { numerator: '1', denominator: '1' },
    };
  if (
    lowering.status !== 'exact-scheduled-magic-rotation-lowering' ||
    lowering.certificate.batchPlan === null
  )
    return {
      status: 'symbolic-magic-demand-not-certified' as const,
      scope,
      reservedWork,
      lowering,
      cohort: null,
    };
  const batches = lowering.certificate.batchPlan.batches;
  const cohortRequest = {
    ...r.cohort,
    contextId: r.lowering.supply.contextId,
    periodTicks: r.lowering.supply.factoryPeriodCycles,
    demands: batches.map((b, i) => ({
      id: 'certified-rm-batch:' + i,
      releaseTick: b.startCycle,
      deadlineTick: b.startCycle,
      states: b.rotationIds.length,
    })),
  };
  return {
    status: 'prepared' as const,
    scope,
    reservedWork,
    lowering,
    cohortRequest,
    boundMagicDemandIds: batches.flatMap((b) => b.rotationIds),
  };
}

/** Conservative joint quality admission over the shared exact compiler demand. */
export function certifyMagicRmAdmission(input: CertifiedMagicRmAdmissionRequest) {
  const prepared = prepareCertifiedMagicRmDemand(input);
  if (prepared.status !== 'prepared') return prepared;
  const { scope, reservedWork, lowering, cohortRequest, boundMagicDemandIds } = prepared;
  const cohort = certifyHeterogeneousRmDeadlineQuality(cohortRequest);

  return {
    status: cohort.eligible
      ? ('declared-symbolic-rm-deadline-quality-admitted' as const)
      : ('declared-symbolic-rm-deadline-quality-not-admitted' as const),
    scope,
    reservedWork,
    lowering,
    cohort,
    probabilityDeadlinesAndNoConsumedLogicalErrorLower:
      cohort.probabilityDeadlinesAndNoConsumedLogicalErrorLower,
    boundMagicDemandIds,
    quantumAdvantageClaimAllowed: false as const,
  };
}
