import { createHash } from 'node:crypto';
import {
  planNonpreemptiveProtectedQueueBackfill,
  type NonpreemptiveProtectedQueueBackfillRequest,
} from '../../research/nonpreemptive-protected-queue-backfill.js';
import { verifyNonpreemptiveProtectedQueueBackfill } from '../../research/nonpreemptive-protected-queue-backfill-replay.js';
import type { StagedBellServiceWindowCensusRequest } from '../../research/staged-bell-service-window-census.js';
import {
  compileStagedBellProtectedPairPlanningArtifact,
  type StagedBellProtectedPairPlanningArtifactRequest,
} from './staged-bell-protected-pair-planning-artifact.js';
import { verifyStagedBellProtectedPairPlanningArtifact } from './staged-bell-protected-pair-planning-artifact-replay.js';
export interface ProtectedResourceBellBackfillMenuRequest {
  readonly queue: NonpreemptiveProtectedQueueBackfillRequest;
  readonly sources: readonly StagedBellServiceWindowCensusRequest[];
  readonly jobBellDemands: ReadonlyArray<{
    readonly jobId: string;
    readonly demands: ReadonlyArray<{
      readonly id: string;
      readonly channelId: string;
      readonly offsetTicks: number;
    }>;
  }>;
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly backfillIds: readonly string[];
  }>;
  readonly objective: 'maximum-count' | 'lexicographic-backfill-order';
  readonly matchingCaps: Pick<
    StagedBellProtectedPairPlanningArtifactRequest['matching'],
    'maximumEdgeChecks' | 'maximumMatchingWork'
  >;
  readonly sourceWorkPerCandidate: number;
  readonly maximumAggregateFeasibilityChecks: number;
  readonly maximumAggregateSourceWork: number;
  readonly maximumAggregateEdgeChecks: number;
  readonly maximumAggregateMatchingWork: number;
}
/** Finite original lower-job menu under both half-open resource reservations
 * and one-use staged Bell-pair windows. Each candidate must establish all
 * protected reservations, all selected lower jobs and all required pairs.
 * The protected queue and fixed source traces never vary across candidates. */
export function selectProtectedResourceBellBackfillMenu(
  input: ProtectedResourceBellBackfillMenuRequest,
) {
  const r = structuredClone(input),
    scope = 'verified-finite-joint-protected-resource-and-Bell-backfill-menu' as const;
  const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b;
  const count = r.candidates.length;
  if (
    !safe(count, 1, 128) ||
    !['maximum-count', 'lexicographic-backfill-order'].includes(r.objective) ||
    !safe(r.maximumAggregateFeasibilityChecks, 1, 1000000) ||
    !safe(r.maximumAggregateSourceWork, 1, 100000000) ||
    !safe(r.maximumAggregateEdgeChecks, 1, 100000000) ||
    !safe(r.maximumAggregateMatchingWork, 1, 1000000000) ||
    !safe(r.queue.maximumAggregateFeasibilityChecks, 1, 10000) ||
    !safe(r.sourceWorkPerCandidate, 1, 20000000) ||
    !safe(r.matchingCaps.maximumEdgeChecks, 1, 20000000) ||
    !safe(r.matchingCaps.maximumMatchingWork, 1, 100000000) ||
    count * r.queue.maximumAggregateFeasibilityChecks > r.maximumAggregateFeasibilityChecks ||
    count * r.sourceWorkPerCandidate > r.maximumAggregateSourceWork ||
    count * r.matchingCaps.maximumEdgeChecks > r.maximumAggregateEdgeChecks ||
    BigInt(count) * BigInt(r.matchingCaps.maximumMatchingWork) >
      BigInt(r.maximumAggregateMatchingWork) ||
    new Set(r.candidates.map((c) => c.id)).size !== count ||
    r.candidates.some((c) => typeof c.id !== 'string' || !c.id.trim())
  )
    throw new RangeError('Invalid joint protected backfill finite menu caps');
  const jobs = [...r.queue.protectedJobs, ...r.queue.backfill],
    jobById = new Map(jobs.map((j) => [j.id, j]));
  if (
    jobById.size !== jobs.length ||
    r.jobBellDemands.length !== jobs.length ||
    new Set(r.jobBellDemands.map((j) => j.jobId)).size !== jobs.length
  )
    throw new RangeError('Incomplete original job Bell demand map');
  const demandIds = new Set<string>(),
    demandByJob = new Map(r.jobBellDemands.map((x) => [x.jobId, x.demands]));
  for (const j of r.jobBellDemands) {
    const job = jobById.get(j.jobId);
    if (!job || j.demands.length > 64)
      throw new RangeError('Unknown or oversized original Bell demand job');
    for (const d of j.demands) {
      if (
        typeof d.id !== 'string' ||
        !d.id.trim() ||
        demandIds.has(d.id) ||
        typeof d.channelId !== 'string' ||
        !d.channelId.trim() ||
        !safe(d.offsetTicks, 0, Number.MAX_SAFE_INTEGER) ||
        (job.durationTicks !== null && d.offsetTicks >= job.durationTicks)
      )
        throw new RangeError('Invalid original fixed-offset Bell demand');
      demandIds.add(d.id);
    }
  }
  if (r.queue.protectedJobs.every((j) => demandByJob.get(j.id)!.length === 0))
    throw new RangeError('At least one protected Bell demand is required');
  const lowIndex = new Map(r.queue.backfill.map((j, i) => [j.id, i]));
  const add = (a: number, b: number) => {
    const sum = BigInt(a) + BigInt(b);
    if (sum > BigInt(Number.MAX_SAFE_INTEGER))
      throw new RangeError('Bell consumption tick overflow');
    return Number(sum);
  };
  const rows = [],
    proofs = [];
  let selectedId: string | null = null,
    best: readonly boolean[] | null = null,
    bestCount = -1,
    protectedReference: string | null = null,
    pairReference: string | null = null;
  for (const candidate of r.candidates) {
    const ids = candidate.backfillIds,
      indices = ids.map((id) => lowIndex.get(id));
    if (indices.some((v, i) => v === undefined || (i > 0 && v <= indices[i - 1]!)))
      throw new RangeError('Candidate lower jobs not unique original-order subset');
    const queue = { ...r.queue, backfill: indices.map((i) => r.queue.backfill[i!]!) };
    const resourceProof = planNonpreemptiveProtectedQueueBackfill(queue),
      resourceReplay = verifyNonpreemptiveProtectedQueueBackfill(queue, resourceProof);
    if (!resourceReplay.certificate || !resourceProof.certificate)
      return { status: 'joint-resource-proof-withheld' as const, scope, certificate: null };
    const reference = JSON.stringify([
      resourceReplay.certificate.protectedReservations,
      resourceReplay.certificate.failedProtectedJobId,
    ]);
    if (protectedReference !== null && reference !== protectedReference)
      throw new Error('Original protected reservation commitments differ across candidate menu');
    protectedReference = reference;
    let pairProof: ReturnType<typeof compileStagedBellProtectedPairPlanningArtifact> | null = null,
      pairReplay: ReturnType<typeof verifyStagedBellProtectedPairPlanningArtifact> | null = null,
      rejection: string | null = null;
    if (
      !resourceReplay.certificate.completeProtectedQueue ||
      JSON.stringify(resourceReplay.certificate.acceptedBackfillIds) !== JSON.stringify(ids)
    )
      rejection = 'resource-inadmissible';
    else {
      const fixed = resourceReplay.certificate.protectedReservations.flatMap((x) =>
        demandByJob.get(x.id)!.map((d) => ({
          id: d.id,
          channelId: d.channelId,
          consumeTick: add(x.startTick, d.offsetTicks),
        })),
      );
      const low = queue.backfill.flatMap((x) =>
        demandByJob.get(x.id)!.length
          ? [
              {
                id: x.id,
                demands: demandByJob.get(x.id)!.map((d) => ({
                  id: d.id,
                  channelId: d.channelId,
                  consumeTick: add(queue.nowTick, d.offsetTicks),
                })),
              },
            ]
          : [],
      );
      const request = {
        sources: r.sources,
        matching: { ...r.matchingCaps, protectedDemands: fixed, backfill: low },
        maximumAggregateSourceWork: r.sourceWorkPerCandidate,
      };
      pairProof = compileStagedBellProtectedPairPlanningArtifact(request);
      pairReplay = verifyStagedBellProtectedPairPlanningArtifact(request, pairProof);
      if (!pairReplay.certificate)
        return { status: 'joint-Bell-pair-proof-withheld' as const, scope, certificate: null };
      const protectedPairs = JSON.stringify(pairReplay.certificate.protectedAssignments);
      if (pairReference !== null && protectedPairs !== pairReference)
        throw new Error('Original protected pair commitments differ across candidate menu');
      pairReference = protectedPairs;
      if (
        !pairReplay.certificate.protectedAssignments ||
        JSON.stringify(pairReplay.certificate.acceptedBackfillIds) !==
          JSON.stringify(low.map((x) => x.id))
      )
        rejection = 'Bell-pair-inadmissible';
    }
    const admitted = rejection === null,
      vector = r.queue.backfill.map((x) => ids.includes(x.id));
    rows.push({ id: candidate.id, admitted, rejection, backfillIds: ids, admissionVector: vector });
    proofs.push({ id: candidate.id, resourceProof, resourceReplay, pairProof, pairReplay });
    if (admitted) {
      const preferable =
        best === null ||
        (r.objective === 'maximum-count'
          ? ids.length > bestCount
          : vector.some(
              (v, i) => v && !best![i] && vector.slice(0, i).every((x, j) => x === best![j]),
            ));
      if (preferable) {
        best = vector;
        bestCount = ids.length;
        selectedId = candidate.id;
      }
    }
  }
  const artifactDigest = createHash('sha256')
    .update(JSON.stringify([r, rows, proofs, selectedId]))
    .digest('hex');
  return {
    status: 'verified-finite-joint-protected-resource-Bell-menu' as const,
    scope,
    certificate: {
      selectedId,
      rows,
      proofs,
      artifactDigest,
      hardwareExecuted: false as const,
      alternativeConsumeHistoriesEstablished: false as const,
      globalSchedulingOptimumProved: false as const,
    },
  };
}
