import { validateJobShopSchedule, type JobShopOperation } from '../core/job-shop-windows.js';
import { propagateJobShopResourceOrders } from '../core/job-shop-resource-propagation.js';
import { verifyJobShopPropagationProof } from './job-shop-propagation-proof-replay.js';
import { certifyJobShopDisjunctiveProof } from './job-shop-disjunctive-proof.js';
import { verifyJobShopDisjunctiveProof } from './job-shop-disjunctive-proof-replay.js';
export interface JobShopMakespanProofArtifactRequest {
  readonly operations: readonly JobShopOperation[];
  readonly proposedStarts: ReadonlyArray<{ readonly id: string; readonly start: number }>;
  readonly maximumPropagationWork: number;
  readonly maximumPropagationReplayWork: number;
  readonly maximumProofNodes: number;
  readonly maximumProofWork: number;
  readonly maximumProofEnergyChecks?: number;
}
/** Verify a concrete incumbent and prove the immediately smaller integer
 * horizon infeasible, first with independently replayed sound resource
 * propagation, then an explicit disjunctive certificate when necessary. */
export function certifyJobShopMakespanProofArtifact(input: JobShopMakespanProofArtifactRequest) {
  const r = structuredClone(input),
    scope = 'classical-exact-job-shop-incumbent-and-predecessor-horizon-proof' as const,
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  if (
    !safe(r.maximumPropagationWork, 0, 10000000) ||
    !safe(r.maximumPropagationReplayWork, 1, 20000000) ||
    !safe(r.maximumProofNodes, 1, 100000) ||
    !safe(r.maximumProofWork, 1, 100000000) ||
    (r.maximumProofEnergyChecks !== undefined && !safe(r.maximumProofEnergyChecks, 0, 10000000))
  )
    throw new RangeError('Invalid job-shop makespan certificate caps');
  const starts = new Map(r.proposedStarts.map((x) => [x.id, x.start]));
  if (starts.size !== r.proposedStarts.length || r.proposedStarts.length !== r.operations.length)
    throw new RangeError('Invalid complete proposed schedule');
  const makespan = validateJobShopSchedule(r.operations, starts, Number.MAX_SAFE_INTEGER);
  if (makespan === null) throw new RangeError('Proposed job-shop schedule is infeasible');
  if (makespan <= 0) throw new RangeError('Positive integer makespan required');
  const prior = makespan - 1,
    propagation = propagateJobShopResourceOrders(r.operations, prior, r.maximumPropagationWork),
    independentPropagation = verifyJobShopPropagationProof({
      operations: r.operations,
      horizon: prior,
      claimed: propagation,
      maxReplayWork: r.maximumPropagationReplayWork,
    });
  if (!independentPropagation.certificate)
    return {
      status: 'job-shop-makespan-propagation-replay-withheld' as const,
      scope,
      certificate: null,
    };
  let disjunctive: ReturnType<typeof certifyJobShopDisjunctiveProof> | null = null,
    independentDisjunctive: ReturnType<typeof verifyJobShopDisjunctiveProof> | null = null;
  if (propagation.status !== 'infeasible') {
    const request = {
      operations: propagation.operations,
      horizon: prior,
      maximumNodes: r.maximumProofNodes,
      maximumWork: r.maximumProofWork,
      ...(r.maximumProofEnergyChecks === undefined
        ? {}
        : { maximumEnergyChecks: r.maximumProofEnergyChecks }),
    };
    disjunctive = certifyJobShopDisjunctiveProof(request);
    independentDisjunctive = verifyJobShopDisjunctiveProof(request, disjunctive);
    if (!independentDisjunctive.certificate)
      return {
        status: 'job-shop-makespan-disjunctive-proof-withheld' as const,
        scope,
        certificate: null,
      };
    if (independentDisjunctive.status === 'verified-feasible-job-shop-disjunctive-schedule')
      return {
        status: 'job-shop-incumbent-not-optimal' as const,
        scope,
        certificate: {
          proposedMakespan: makespan,
          improvedStarts: independentDisjunctive.certificate.starts,
          hardwareExecuted: false as const,
        },
      };
  }
  return {
    status: 'certified-optimal-job-shop-makespan-artifact' as const,
    scope,
    certificate: {
      proposedStarts: r.proposedStarts,
      makespan,
      infeasiblePredecessorHorizon: prior,
      propagationProof: propagation,
      independentPropagationReplay: independentPropagation,
      disjunctiveProof: disjunctive,
      independentDisjunctiveReplay: independentDisjunctive,
      hardwareExecuted: false as const,
    },
  };
}
