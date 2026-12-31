import { createHash } from 'node:crypto';
import {
  planNonpreemptiveProtectedBackfill,
  type NonpreemptiveProtectedBackfillRequest,
  type ProtectedBackfillInterval,
} from './nonpreemptive-protected-backfill.js';
import { verifyNonpreemptiveProtectedBackfill } from './nonpreemptive-protected-backfill-replay.js';
export interface NonpreemptiveProtectedQueueBackfillRequest extends Omit<
  NonpreemptiveProtectedBackfillRequest,
  'protectedJob' | 'maxFeasibilityChecks'
> {
  readonly protectedJobs: ReadonlyArray<NonpreemptiveProtectedBackfillRequest['protectedJob']>;
  readonly maximumAggregateFeasibilityChecks: number;
}
/** Freeze an explicit protected priority order, reserve each high job's
 * earliest feasible interval against original and earlier reservations,
 * then allow low backfills only against the entire protected set.
 * A failed protected job stops all low admission; no global optimum claim. */
export function planNonpreemptiveProtectedQueueBackfill(
  input: NonpreemptiveProtectedQueueBackfillRequest,
) {
  const r = structuredClone(input),
    scope = 'declared-ordered-protected-reservation-queue-and-greedy-backfill' as const;
  const allIds = [
    ...r.existing.map((x) => x.id),
    ...(r.persistentExisting ?? []).map((x) => x.id),
    ...r.protectedJobs.map((x) => x.id),
    ...r.backfill.map((x) => x.id),
  ];
  if (
    r.protectedJobs.length < 1 ||
    r.protectedJobs.length > 128 ||
    new Set(allIds).size !== allIds.length ||
    allIds.some((x) => typeof x !== 'string' || !x.trim()) ||
    !Number.isSafeInteger(r.maximumAggregateFeasibilityChecks) ||
    r.maximumAggregateFeasibilityChecks < 1 ||
    r.maximumAggregateFeasibilityChecks > 10000 ||
    r.existing.length + (r.persistentExisting?.length ?? 0) + r.protectedJobs.length > 512
  )
    throw new RangeError('Invalid protected queue population or aggregate work cap');
  const protectedReservations: ProtectedBackfillInterval[] = [],
    proofs = [];
  let checks = 0,
    failedProtectedJobId: string | null = null,
    acceptedBackfillIds: string[] = [];
  for (let i = 0; i < r.protectedJobs.length; i++) {
    const job = r.protectedJobs[i]!;
    if (checks >= r.maximumAggregateFeasibilityChecks)
      return {
        status: 'protected-queue-backfill-work-withheld' as const,
        scope,
        certificate: null,
      };
    const request: NonpreemptiveProtectedBackfillRequest = {
      nowTick: r.nowTick,
      resources: r.resources,
      existing: [...r.existing, ...protectedReservations],
      ...(r.persistentExisting === undefined ? {} : { persistentExisting: r.persistentExisting }),
      protectedJob: job,
      backfill: i === r.protectedJobs.length - 1 ? r.backfill : [],
      maxFeasibilityChecks: r.maximumAggregateFeasibilityChecks - checks,
    };
    const proof = planNonpreemptiveProtectedBackfill(request),
      replay = verifyNonpreemptiveProtectedBackfill(request, proof);
    if (!proof.certificate || !replay.certificate)
      return {
        status: 'protected-queue-backfill-proof-withheld' as const,
        scope,
        certificate: null,
      };
    checks += proof.certificate.feasibilityChecks;
    proofs.push({ jobId: job.id, proof, replay });
    if (!proof.certificate.protectedReservation) {
      failedProtectedJobId = job.id;
      break;
    }
    protectedReservations.push(proof.certificate.protectedReservation);
    if (i === r.protectedJobs.length - 1)
      acceptedBackfillIds = proof.certificate.acceptedBackfillIds;
  }
  const completeProtectedQueue =
    failedProtectedJobId === null && protectedReservations.length === r.protectedJobs.length;
  const certificate = {
    protectedReservations,
    failedProtectedJobId,
    completeProtectedQueue,
    acceptedBackfillIds,
    feasibilityChecks: checks,
    proofs,
    hardwareExecuted: false as const,
    globalSchedulingOptimumProved: false as const,
  };
  return {
    status: 'planned-protected-reservation-queue-backfill' as const,
    scope,
    certificate: {
      ...certificate,
      digest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
