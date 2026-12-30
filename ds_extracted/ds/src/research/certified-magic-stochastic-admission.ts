import { type CertifiedMagicRotationLoweringRequest } from './certified-magic-rotation-lowering.js';
import { prepareCertifiedMagicBatchDemand } from './certified-magic-batch-demand.js';
import {
  evaluateProbabilisticMagicSupply,
  type ProbabilisticMagicSupplyRequest,
} from './probabilistic-magic-supply.js';
export interface CertifiedMagicStochasticAdmissionRequest {
  readonly lowering: CertifiedMagicRotationLoweringRequest;
  readonly stochastic: Omit<
    ProbabilisticMagicSupplyRequest,
    'contextId' | 'factories' | 'periodTicks' | 'demands'
  >;
  readonly maxTotalWork: number;
}
/** Bind the actual symbolic signed rotation demand to the declared IID
 * accepted-magic FIFO model. Each batch must have all states by its start,
 * not merely by measurement completion. No average-throughput inference. */
export function certifyMagicStochasticAdmission(r: CertifiedMagicStochasticAdmissionRequest) {
  if (
    !Number.isSafeInteger(r.maxTotalWork) ||
    r.maxTotalWork < 1 ||
    r.maxTotalWork > 200_000_000 ||
    !Number.isSafeInteger(r.lowering.supply.factories) ||
    r.lowering.supply.factories < 1 ||
    r.lowering.supply.factories > 32 ||
    !Number.isSafeInteger(r.stochastic.maxTransitions) ||
    r.stochastic.maxTransitions < 1 ||
    r.stochastic.maxTransitions > 10_000_000
  )
    throw new RangeError('Invalid bounded symbolic stochastic magic admission');
  const reservedWork = r.lowering.maxTotalWork + r.stochastic.maxTransitions;
  const common = {
    reservedWork,
    scope: 'verified-symbolic-magic-demands-declared-independent-acceptance-not-hardware' as const,
  };
  const prepared = prepareCertifiedMagicBatchDemand(
    r.lowering,
    reservedWork,
    r.maxTotalWork,
    'certified-batch:',
  );
  if (prepared.status === 'work-budget-exhausted')
    return { ...common, status: prepared.status, lowering: null, supply: null };
  const lowering = prepared.lowering;
  if (prepared.status === 'no-magic-demand')
    return {
      ...common,
      status: prepared.status,
      lowering,
      supply: null,
      probabilityAllDeadlines: { numerator: '1', denominator: '1' },
    };
  if (prepared.status !== 'prepared')
    return { ...common, status: prepared.status, lowering, supply: null };
  const supply = evaluateProbabilisticMagicSupply({
    ...r.stochastic,
    contextId: r.lowering.supply.contextId,
    factories: r.lowering.supply.factories,
    periodTicks: r.lowering.supply.factoryPeriodCycles,
    demands: prepared.demands,
  });
  return {
    ...common,
    status: supply.eligible
      ? ('declared-stochastic-magic-deadlines-certified' as const)
      : ('declared-stochastic-magic-deadlines-not-admitted' as const),
    lowering,
    supply,
    probabilityAllDeadlines: supply.probabilityAllDeadlines,
    boundMagicDemandIds: prepared.boundMagicDemandIds,
  };
}
