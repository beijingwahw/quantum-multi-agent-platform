import {
  certifyMagicStochasticAdmission,
  type CertifiedMagicStochasticAdmissionRequest,
} from './certified-magic-stochastic-admission.js';
import type { CertifiedMagicRotationLoweringRequest } from './certified-magic-rotation-lowering.js';
export interface CertifiedMagicFactoryCohortRequest {
  readonly lowering: Omit<CertifiedMagicRotationLoweringRequest, 'supply'> & {
    readonly supply: Omit<CertifiedMagicRotationLoweringRequest['supply'], 'factories'>;
  };
  readonly stochastic: CertifiedMagicStochasticAdmissionRequest['stochastic'];
  readonly maximumFactories: number;
  readonly maximumMakespanCycles?: number;
  readonly maxTotalWork: number;
}
/** Explicit finite cohort search re-lowers and verifies the symbolic
 * schedule at each factory count. More factories can change batch timing;
 * never infer probability or minimality by average throughput. */
export function selectCertifiedMagicFactoryCohort(r: CertifiedMagicFactoryCohortRequest) {
  if (
    !Number.isSafeInteger(r.maximumFactories) ||
    r.maximumFactories < 1 ||
    r.maximumFactories > 32 ||
    !Number.isSafeInteger(r.maxTotalWork) ||
    r.maxTotalWork < 1 ||
    r.maxTotalWork > 200_000_000 ||
    (r.maximumMakespanCycles !== undefined &&
      (!Number.isSafeInteger(r.maximumMakespanCycles) || r.maximumMakespanCycles < 0))
  )
    throw new RangeError('Invalid declared magic factory cohort search');
  const perCohort = r.lowering.maxTotalWork + r.stochastic.maxTransitions;
  if (!Number.isSafeInteger(perCohort) || perCohort < 1 || perCohort > 200_000_000)
    throw new RangeError('Invalid per-cohort proof budget');
  let reservedWork = 0,
    unresolved = false;
  type Report = ReturnType<typeof certifyMagicStochasticAdmission>;
  const attempts: Array<{
    factories: number;
    report: Report | null;
    withinMakespan: boolean | null;
    boundedFailure?: string;
  }> = [];
  const common = {
    scope:
      'finite-declared-symbolic-magic-cohort-search-independent-acceptance-not-device' as const,
  };
  for (let factories = 1; factories <= r.maximumFactories; factories++) {
    if (reservedWork + perCohort > r.maxTotalWork)
      return {
        ...common,
        status: 'cohort-search-work-exhausted' as const,
        reservedWork,
        attempts,
        selected: null,
      };
    reservedWork += perCohort;
    let report: Report;
    try {
      report = certifyMagicStochasticAdmission({
        lowering: { ...r.lowering, supply: { ...r.lowering.supply, factories } },
        stochastic: r.stochastic,
        maxTotalWork: perCohort,
      });
    } catch (e) {
      if (
        e instanceof RangeError &&
        /stochastic magic .*budget|factory attempt horizon exceeds work budget/i.test(e.message)
      ) {
        unresolved = true;
        attempts.push({ factories, report: null, withinMakespan: null, boundedFailure: e.message });
        continue;
      }
      throw e;
    }
    if (report.status === 'no-magic-demand') {
      attempts.push({ factories, report, withinMakespan: true });
      return {
        ...common,
        status: 'no-magic-factory-required' as const,
        reservedWork,
        attempts,
        selected: { factories: 0, report },
      };
    }
    const batch = report.lowering?.certificate?.batchPlan,
      within =
        batch === undefined || batch === null
          ? null
          : r.maximumMakespanCycles === undefined ||
            batch.makespanCycles <= r.maximumMakespanCycles;
    attempts.push({ factories, report, withinMakespan: within });
    if (report.status === 'declared-stochastic-magic-deadlines-certified' && within === true)
      return {
        ...common,
        status: unresolved
          ? ('certified-cohort-minimality-unresolved' as const)
          : ('minimum-certified-factory-cohort' as const),
        reservedWork,
        attempts,
        selected: { factories, report },
      };
    if (
      report.status === 'work-budget-exhausted' ||
      report.status === 'symbolic-magic-demand-not-certified'
    )
      unresolved = true;
  }
  return {
    ...common,
    status: unresolved
      ? ('cohort-search-minimality-unresolved' as const)
      : ('no-admitted-declared-cohort' as const),
    reservedWork,
    attempts,
    selected: null,
  };
}
