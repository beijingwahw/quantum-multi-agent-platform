import { validateJobShopSchedule } from '../core/job-shop-windows.js';
import { verifyJobShopPropagationProof } from './job-shop-propagation-proof-replay.js';
import { verifyJobShopDisjunctiveProof } from './job-shop-disjunctive-proof-replay.js';
import type {
  JobShopMakespanProofArtifactRequest,
  certifyJobShopMakespanProofArtifact,
} from './job-shop-makespan-proof-artifact.js';
export type JobShopMakespanProofArtifactReport = ReturnType<
  typeof certifyJobShopMakespanProofArtifact
>;
/** Independently validate the incumbent and replay sound propagation and all
 * disjunctive closure evidence for the predecessor integer horizon. */
export function verifyJobShopMakespanProofArtifact(
  input: JobShopMakespanProofArtifactRequest,
  claimed: JobShopMakespanProofArtifactReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (
    !safe(r.maximumPropagationWork, 0, 10000000) ||
    !safe(r.maximumPropagationReplayWork, 1, 20000000) ||
    !safe(r.maximumProofNodes, 1, 100000) ||
    !safe(r.maximumProofWork, 1, 100000000) ||
    (r.maximumProofEnergyChecks !== undefined && !safe(r.maximumProofEnergyChecks, 0, 10000000))
  )
    throw new RangeError('Invalid job-shop makespan replay caps');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const starts = new Map(r.proposedStarts.map((x) => [x.id, x.start])),
    makespan = validateJobShopSchedule(r.operations, starts, Number.MAX_SAFE_INTEGER);
  if (
    makespan === null ||
    makespan <= 0 ||
    starts.size !== r.proposedStarts.length ||
    starts.size !== r.operations.length ||
    !Object.is(p.scope, 'classical-exact-job-shop-incumbent-and-predecessor-horizon-proof') ||
    !Object.is(p.certificate.hardwareExecuted, false)
  )
    return mismatch('original incumbent or proof scope differs');
  if (p.status === 'job-shop-incumbent-not-optimal') {
    const x = p.certificate,
      improved = new Map(x.improvedStarts.map((row) => [row.id, row.start]));
    if (
      x.proposedMakespan !== makespan ||
      improved.size !== x.improvedStarts.length ||
      validateJobShopSchedule(r.operations, improved, makespan - 1) === null
    )
      return mismatch('invalid improved incumbent witness');
    return {
      status: 'verified-job-shop-incumbent-not-optimal' as const,
      certificate: { hardwareExecuted: false as const },
    };
  }
  if (!Object.is(p.status, 'certified-optimal-job-shop-makespan-artifact'))
    return mismatch('invalid optimality proof status');
  const c = p.certificate,
    prior = makespan - 1,
    propagation = verifyJobShopPropagationProof({
      operations: r.operations,
      horizon: prior,
      claimed: c.propagationProof,
      maxReplayWork: r.maximumPropagationReplayWork,
    });
  if (
    !propagation.certificate ||
    c.propagationProof.work > r.maximumPropagationWork ||
    JSON.stringify([
      c.proposedStarts,
      c.makespan,
      c.infeasiblePredecessorHorizon,
      c.independentPropagationReplay,
    ]) !== JSON.stringify([r.proposedStarts, makespan, prior, propagation])
  )
    return mismatch('independent original incumbent/preprocessing proof differs');
  if (c.propagationProof.status === 'infeasible') {
    if (c.disjunctiveProof !== null || c.independentDisjunctiveReplay !== null)
      return mismatch('unexpected disjunctive proof on contradicted propagated horizon');
  } else {
    if (!c.disjunctiveProof) return mismatch('missing predecessor-horizon disjunctive proof');
    const v = verifyJobShopDisjunctiveProof(
      {
        operations: c.propagationProof.operations,
        horizon: prior,
        maximumNodes: r.maximumProofNodes,
        maximumWork: r.maximumProofWork,
        ...(r.maximumProofEnergyChecks === undefined
          ? {}
          : { maximumEnergyChecks: r.maximumProofEnergyChecks }),
      },
      c.disjunctiveProof,
    );
    if (
      v.status !== 'verified-infeasible-job-shop-disjunctive-tree' ||
      JSON.stringify(v) !== JSON.stringify(c.independentDisjunctiveReplay)
    )
      return mismatch('predecessor horizon is not independently certified infeasible');
  }
  return {
    status: 'verified-optimal-job-shop-makespan-artifact' as const,
    certificate: {
      makespan,
      infeasiblePredecessorHorizon: prior,
      hardwareExecuted: false as const,
    },
  };
}
