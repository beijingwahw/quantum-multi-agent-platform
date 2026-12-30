import {
  propagateJobShopWindows,
  validateJobShopSchedule,
  type JobShopOperation,
} from '../core/job-shop-windows.js';
import { exactPropagatedJobShopFeasibility } from './job-shop-propagated-search.js';
export interface PropagatedJobShopMakespanRequest {
  readonly operations: readonly JobShopOperation[];
  readonly initial: ReadonlyMap<string, number>;
  readonly maxPropagationWork: number;
  readonly maxNodes: number;
  readonly maxHorizonChecks: number;
}
/** Exact makespan optimization from a verified incumbent with sound unary
 * resource order/window propagation and separate cumulative proof budgets.
 * No unknown or partially propagated horizon is called infeasible. */
export function optimizePropagatedJobShopMakespan(input: PropagatedJobShopMakespanRequest) {
  const r = structuredClone(input),
    safe = (v: number, hi: number) => Number.isSafeInteger(v) && v >= 0 && v <= hi;
  if (
    r.operations.length > 64 ||
    !safe(r.maxPropagationWork, 10000000) ||
    !safe(r.maxNodes, 100000) ||
    !safe(r.maxHorizonChecks, 64)
  )
    throw new RangeError('Invalid bounded propagated job-shop makespan proof');
  let starts = new Map(r.initial);
  const first = validateJobShopSchedule(r.operations, starts, Number.MAX_SAFE_INTEGER);
  if (first === null)
    throw new RangeError('Propagated job-shop optimization requires a verified incumbent');
  let makespan = first,
    lowerBound = propagateJobShopWindows(r.operations, makespan).lowerBound,
    nodes = 0,
    propagationWork = 0;
  const scope =
    'classical-exact-job-shop-makespan-with-sound-resource-preprocessing-reference' as const;
  const checks = [];
  while (
    lowerBound < makespan &&
    checks.length < r.maxHorizonChecks &&
    (nodes < r.maxNodes || propagationWork < r.maxPropagationWork)
  ) {
    const horizon = lowerBound + Math.floor((makespan - lowerBound) / 2);
    const check = exactPropagatedJobShopFeasibility(
      r.operations,
      horizon,
      r.maxPropagationWork - propagationWork,
      r.maxNodes - nodes,
    );
    propagationWork += check.propagation.work;
    nodes += check.result.nodes;
    checks.push({
      horizon,
      propagationStatus: check.propagation.status,
      propagationProof: check.propagation.proof,
      work: check.propagation.work,
      nodes: check.result.nodes,
      outcome: check.result.status,
    });
    if (check.result.status === 'budget-exhausted') break;
    if (check.result.status === 'infeasible') {
      lowerBound = horizon + 1;
      continue;
    }
    const verified = validateJobShopSchedule(r.operations, check.result.starts, horizon);
    if (verified === null || verified < lowerBound)
      throw new Error('Propagated makespan proof contradicts original incumbent or lower bound');
    makespan = verified;
    starts = new Map(check.result.starts);
  }
  return {
    status:
      lowerBound === makespan ? ('certified-optimal' as const) : ('budget-exhausted' as const),
    scope,
    certificate: {
      starts,
      lowerBound,
      makespan,
      nodes,
      propagationWork,
      checks,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
