import { validateJobShopSchedule, type JobShopOperation } from '../core/job-shop-windows.js';
import { propagateJobShopResourceOrders } from '../core/job-shop-resource-propagation.js';
import {
  exactJobShopFeasibility,
  type ExactJobShopFeasibility,
} from './job-shop-exact-feasibility.js';

/** Apply sound unary-resource preprocessing before the exact reference
 * search. Both budgets are separate; a partial preprocessing result is
 * admissible, but neither exhausted budget is a proof of infeasibility. */
export function exactPropagatedJobShopFeasibility(
  operations: readonly JobShopOperation[],
  horizon: number,
  maxPropagationWork: number,
  maxNodes: number,
) {
  if (!Number.isSafeInteger(maxNodes) || maxNodes < 0 || maxNodes > 100000)
    throw new RangeError('Invalid exact propagated search node budget');
  const propagation = propagateJobShopResourceOrders(operations, horizon, maxPropagationWork);
  let result: ExactJobShopFeasibility;
  if (propagation.status === 'infeasible') result = { status: 'infeasible', nodes: 0 };
  else result = exactJobShopFeasibility(propagation.operations, horizon, maxNodes);
  if (
    result.status === 'feasible' &&
    validateJobShopSchedule(operations, result.starts, horizon) === null
  )
    throw new Error('Propagated search contradicted the original model');
  return {
    result,
    propagation,
    scope: 'classical-exact-reference-with-sound-resource-preprocessing' as const,
  };
}
