import { createHash } from 'node:crypto';
import { verifyNonpreemptiveProtectedQueueBackfill } from '../../research/nonpreemptive-protected-queue-backfill-replay.js';
import { verifyStagedBellProtectedPairPlanningArtifact } from './staged-bell-protected-pair-planning-artifact-replay.js';
import type {
  ProtectedResourceBellBackfillMenuRequest,
  selectProtectedResourceBellBackfillMenu,
} from './protected-resource-bell-backfill-menu.js';
export type ProtectedResourceBellBackfillMenuReport = ReturnType<
  typeof selectProtectedResourceBellBackfillMenu
>;
export function verifyProtectedResourceBellBackfillMenu(
  input: ProtectedResourceBellBackfillMenuRequest,
  claimed: ProtectedResourceBellBackfillMenuReport,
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
  try {
    const safe = (x: number, a: number, b: number) => Number.isSafeInteger(x) && x >= a && x <= b,
      count = r.candidates.length;
    if (
      !safe(count, 1, 128) ||
      c.proofs.length !== count ||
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
      new Set(r.candidates.map((x) => x.id)).size !== count ||
      r.candidates.some((x) => typeof x.id !== 'string' || !x.id.trim())
    )
      return mismatch('Original complete joint menu caps differ');
    const jobs = [...r.queue.protectedJobs, ...r.queue.backfill],
      jobById = new Map(jobs.map((x) => [x.id, x]));
    if (
      jobById.size !== jobs.length ||
      r.jobBellDemands.length !== jobs.length ||
      new Set(r.jobBellDemands.map((x) => x.jobId)).size !== jobs.length
    )
      return mismatch('Original job Bell demand population differs');
    const ids = new Set<string>(),
      demands = new Map(r.jobBellDemands.map((x) => [x.jobId, x.demands]));
    for (const entry of r.jobBellDemands) {
      const j = jobById.get(entry.jobId);
      if (!j || entry.demands.length > 64) return mismatch('Unknown original Bell demand job');
      for (const d of entry.demands) {
        if (
          typeof d.id !== 'string' ||
          !d.id.trim() ||
          ids.has(d.id) ||
          typeof d.channelId !== 'string' ||
          !d.channelId.trim() ||
          !safe(d.offsetTicks, 0, Number.MAX_SAFE_INTEGER) ||
          (j.durationTicks !== null && d.offsetTicks >= j.durationTicks)
        )
          return mismatch('Invalid original Bell offset or identity');
        ids.add(d.id);
      }
    }
    if (r.queue.protectedJobs.every((x) => demands.get(x.id)!.length === 0))
      return mismatch('Missing original protected Bell demand');
    const add = (a: number, b: number) => {
      const t = BigInt(a) + BigInt(b);
      if (t > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Original Bell offset overflow');
      return Number(t);
    };
    const rows: typeof c.rows = [],
      eligible: Array<{ id: string; index: number; vector: boolean[]; count: number }> = [];
    let protectedReference: string | null = null,
      pairReference: string | null = null;
    for (let i = 0; i < count; i++) {
      const candidate = r.candidates[i]!,
        actual = c.proofs[i]!;
      if (actual.id !== candidate.id) return mismatch('Original candidate proof identity differs');
      const selected = r.queue.backfill.filter((x) => candidate.backfillIds.includes(x.id));
      if (JSON.stringify(selected.map((x) => x.id)) !== JSON.stringify(candidate.backfillIds))
        return mismatch('Original lower candidate is not ordered unique subset');
      const queue = { ...r.queue, backfill: selected },
        resource = verifyNonpreemptiveProtectedQueueBackfill(queue, actual.resourceProof);
      if (
        !resource.certificate ||
        JSON.stringify(resource) !== JSON.stringify(actual.resourceReplay)
      )
        return mismatch('Original queue resource evidence differs');
      const reference = JSON.stringify([
        resource.certificate.protectedReservations,
        resource.certificate.failedProtectedJobId,
      ]);
      if (protectedReference !== null && reference !== protectedReference)
        return mismatch('Protected resource commitments differ across candidates');
      protectedReference = reference;
      let rejection: string | null = null;
      if (
        !resource.certificate.completeProtectedQueue ||
        JSON.stringify(resource.certificate.acceptedBackfillIds) !==
          JSON.stringify(candidate.backfillIds)
      ) {
        if (actual.pairProof !== null || actual.pairReplay !== null)
          return mismatch('Resource-rejected candidate has unexpected pair proof');
        rejection = 'resource-inadmissible';
      } else {
        if (!actual.pairProof || !actual.pairReplay)
          return mismatch('Missing original pair proof for resource-eligible candidate');
        const protectedDemands = r.queue.protectedJobs.flatMap((j) => {
          const reservation = resource.certificate.protectedReservations.find((x) => x.id === j.id);
          if (!reservation) throw new Error('Original protected reservation missing');
          return demands.get(j.id)!.map((d) => ({
            id: d.id,
            channelId: d.channelId,
            consumeTick: add(reservation.startTick, d.offsetTicks),
          }));
        });
        const low = selected.flatMap((j) => {
          const group = demands.get(j.id)!;
          return group.length
            ? [
                {
                  id: j.id,
                  demands: group.map((d) => ({
                    id: d.id,
                    channelId: d.channelId,
                    consumeTick: add(r.queue.nowTick, d.offsetTicks),
                  })),
                },
              ]
            : [];
        });
        const pair = verifyStagedBellProtectedPairPlanningArtifact(
          {
            sources: r.sources,
            matching: { ...r.matchingCaps, protectedDemands, backfill: low },
            maximumAggregateSourceWork: r.sourceWorkPerCandidate,
          },
          actual.pairProof,
        );
        if (!pair.certificate || JSON.stringify(pair) !== JSON.stringify(actual.pairReplay))
          return mismatch('Original staged pair planning replay differs');
        const ref = JSON.stringify(pair.certificate.protectedAssignments);
        if (pairReference !== null && pairReference !== ref)
          return mismatch('Protected pair commitments differ across candidates');
        pairReference = ref;
        if (
          !pair.certificate.protectedAssignments ||
          JSON.stringify(pair.certificate.acceptedBackfillIds) !==
            JSON.stringify(low.map((x) => x.id))
        )
          rejection = 'Bell-pair-inadmissible';
      }
      const admitted = rejection === null,
        vector = r.queue.backfill.map((x) => candidate.backfillIds.includes(x.id));
      rows.push({
        id: candidate.id,
        admitted,
        rejection,
        backfillIds: candidate.backfillIds,
        admissionVector: vector,
      });
      if (admitted)
        eligible.push({ id: candidate.id, index: i, vector, count: candidate.backfillIds.length });
    }
    eligible.sort((a, b) => {
      if (r.objective === 'maximum-count') return b.count - a.count || a.index - b.index;
      for (let i = 0; i < a.vector.length; i++)
        if (a.vector[i] !== b.vector[i]) return a.vector[i] ? -1 : 1;
      return a.index - b.index;
    });
    const selectedId = eligible[0]?.id ?? null,
      artifactDigest = createHash('sha256')
        .update(JSON.stringify([r, rows, c.proofs, selectedId]))
        .digest('hex');
    if (
      !Object.is(p.status, 'verified-finite-joint-protected-resource-Bell-menu') ||
      !Object.is(p.scope, 'verified-finite-joint-protected-resource-and-Bell-backfill-menu') ||
      JSON.stringify([
        c.selectedId,
        c.rows,
        c.artifactDigest,
        c.hardwareExecuted,
        c.alternativeConsumeHistoriesEstablished,
        c.globalSchedulingOptimumProved,
      ]) !== JSON.stringify([selectedId, rows, artifactDigest, false, false, false])
    )
      return mismatch('Original joint menu ranking or scope differs');
    return {
      status: 'verified-joint-protected-resource-Bell-menu' as const,
      certificate: { selectedId, rows, artifactDigest, hardwareExecuted: false as const },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
