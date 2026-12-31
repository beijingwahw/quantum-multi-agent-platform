import { createHash } from 'node:crypto';
import type {
  NonpreemptiveProtectedQueueBackfillRequest,
  planNonpreemptiveProtectedQueueBackfill,
} from './nonpreemptive-protected-queue-backfill.js';
import type {
  NonpreemptiveProtectedBackfillRequest,
  ProtectedBackfillInterval,
} from './nonpreemptive-protected-backfill.js';
import { verifyNonpreemptiveProtectedBackfill } from './nonpreemptive-protected-backfill-replay.js';
export type NonpreemptiveProtectedQueueBackfillReport = ReturnType<
  typeof planNonpreemptiveProtectedQueueBackfill
>;
export function verifyNonpreemptiveProtectedQueueBackfill(
  input: NonpreemptiveProtectedQueueBackfillRequest,
  claimed: NonpreemptiveProtectedQueueBackfillReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    reason,
    certificate: null,
  });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  const ids = [
    ...r.existing.map((x) => x.id),
    ...(r.persistentExisting ?? []).map((x) => x.id),
    ...r.protectedJobs.map((x) => x.id),
    ...r.backfill.map((x) => x.id),
  ];
  if (
    r.protectedJobs.length < 1 ||
    r.protectedJobs.length > 128 ||
    new Set(ids).size !== ids.length ||
    ids.some((x) => typeof x !== 'string' || !x.trim()) ||
    !Number.isSafeInteger(r.maximumAggregateFeasibilityChecks) ||
    r.maximumAggregateFeasibilityChecks < 1 ||
    r.maximumAggregateFeasibilityChecks > 10000 ||
    r.existing.length + (r.persistentExisting?.length ?? 0) + r.protectedJobs.length > 512 ||
    c.proofs.length < 1 ||
    c.proofs.length > r.protectedJobs.length
  )
    return mismatch('Original protected queue population or aggregate cap differs');
  const protectedReservations: ProtectedBackfillInterval[] = [];
  let checks = 0,
    failedProtectedJobId: string | null = null,
    acceptedBackfillIds: string[] = [];
  for (let i = 0; i < c.proofs.length; i++) {
    const actual = c.proofs[i]!,
      job = r.protectedJobs[i]!;
    if (actual.jobId !== job.id || checks >= r.maximumAggregateFeasibilityChecks)
      return mismatch('Original protected job order or work differs');
    const request: NonpreemptiveProtectedBackfillRequest = {
      nowTick: r.nowTick,
      resources: r.resources,
      existing: [...r.existing, ...protectedReservations],
      ...(r.persistentExisting === undefined ? {} : { persistentExisting: r.persistentExisting }),
      protectedJob: job,
      backfill: i === r.protectedJobs.length - 1 ? r.backfill : [],
      maxFeasibilityChecks: r.maximumAggregateFeasibilityChecks - checks,
    };
    const replay = verifyNonpreemptiveProtectedBackfill(request, actual.proof);
    if (
      !replay.certificate ||
      Object.is(actual.proof.certificate, null) ||
      JSON.stringify(replay) !== JSON.stringify(actual.replay)
    )
      return mismatch('Original protected reservation and backfill replay differs');
    checks += actual.proof.certificate.feasibilityChecks;
    if (!replay.certificate.protectedReservation) {
      failedProtectedJobId = job.id;
      if (i !== c.proofs.length - 1) return mismatch('Proof continues past failed protected job');
      break;
    }
    protectedReservations.push(replay.certificate.protectedReservation);
    if (i === r.protectedJobs.length - 1)
      acceptedBackfillIds = replay.certificate.acceptedBackfillIds;
  }
  const completeProtectedQueue =
    failedProtectedJobId === null && protectedReservations.length === r.protectedJobs.length;
  if (failedProtectedJobId === null && !completeProtectedQueue)
    return mismatch('Original protected queue proof is incomplete');
  const certificate = {
    protectedReservations,
    failedProtectedJobId,
    completeProtectedQueue,
    acceptedBackfillIds,
    feasibilityChecks: checks,
    proofs: c.proofs,
    hardwareExecuted: false,
    globalSchedulingOptimumProved: false,
  };
  const digest = createHash('sha256')
    .update(JSON.stringify([r, certificate]))
    .digest('hex');
  if (
    !Object.is(p.status, 'planned-protected-reservation-queue-backfill') ||
    !Object.is(p.scope, 'declared-ordered-protected-reservation-queue-and-greedy-backfill') ||
    JSON.stringify(c) !== JSON.stringify({ ...certificate, digest })
  )
    return mismatch('Original protected queue result, aggregate work, scope or digest differs');
  return {
    status: 'verified-protected-reservation-queue-backfill' as const,
    certificate: {
      protectedReservations,
      failedProtectedJobId,
      completeProtectedQueue,
      acceptedBackfillIds,
      digest,
      hardwareExecuted: false as const,
    },
  };
}
