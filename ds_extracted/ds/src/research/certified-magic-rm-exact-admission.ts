import {
  prepareCertifiedMagicRmDemand,
  type CertifiedMagicRmAdmissionRequest,
} from './certified-magic-rm-admission.js';
import {
  evaluateExactRmFifoJointQuality,
  type ExactRmFifoJointQualityRequest,
} from './exact-rm-fifo-joint-quality.js';

export interface CertifiedMagicRmExactAdmissionRequest extends Omit<
  CertifiedMagicRmAdmissionRequest,
  'cohort'
> {
  readonly cohort: Omit<ExactRmFifoJointQualityRequest, 'contextId' | 'periodTicks' | 'demands'>;
}

/** Explicit exact ordered FIFO quality alternative on the same verified
 * compiler demand. No automatic fallback from conservative rejection. */
export function certifyMagicRmExactAdmission(input: CertifiedMagicRmExactAdmissionRequest) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.cohort.maxJointStates) ||
    r.cohort.maxJointStates < 1 ||
    r.cohort.maxJointStates > 100000 ||
    !Number.isSafeInteger(r.cohort.maxJointTransitions) ||
    r.cohort.maxJointTransitions < 1 ||
    r.cohort.maxJointTransitions > 5000000
  )
    throw new RangeError('Invalid exact symbolic RM joint proof budget');
  const prepared = prepareCertifiedMagicRmDemand(r, r.cohort.maxJointTransitions);
  const scope =
    'verified-symbolic-batch-demands-explicit-exact-rm15-ordered-fifo-joint-proof-not-hardware' as const;
  if (prepared.status === 'no-magic-demand')
    return {
      ...prepared,
      scope,
      probabilityDeadlinesAndNoConsumedLogicalError: { numerator: '1', denominator: '1' },
    };
  if (prepared.status !== 'prepared') return { ...prepared, scope };
  const cohort = evaluateExactRmFifoJointQuality({
    ...prepared.cohortRequest,
    maxJointStates: r.cohort.maxJointStates,
    maxJointTransitions: r.cohort.maxJointTransitions,
  });
  if (cohort.proof === null)
    return {
      status: cohort.status,
      scope,
      reservedWork: prepared.reservedWork,
      lowering: prepared.lowering,
      cohort,
    };
  return {
    status: cohort.proof.eligible
      ? ('exact-symbolic-rm-deadline-quality-admitted' as const)
      : ('exact-symbolic-rm-deadline-quality-not-admitted' as const),
    scope,
    reservedWork: prepared.reservedWork,
    lowering: prepared.lowering,
    cohort,
    probabilityDeadlinesAndNoConsumedLogicalError:
      cohort.proof.probabilityDeadlinesAndNoConsumedLogicalError,
    boundMagicDemandIds: prepared.boundMagicDemandIds,
    quantumAdvantageClaimAllowed: false as const,
  };
}
