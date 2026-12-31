import { verifyDistributedBellDemandPlanningArtifact } from '../core/qpu/distributed-bell-demand-planning-artifact-replay.js';
import type {
  DistributedBellBufferArchitectureFrontierRequest,
  certifyDistributedBellBufferArchitectureFrontier,
} from './distributed-bell-buffer-architecture-frontier.js';
export type DistributedBellBufferArchitectureFrontierReport = ReturnType<
  typeof certifyDistributedBellBufferArchitectureFrontier
>;
/** Independently verify every candidate proof and compute nondominance
 * via the complete ordered pair census. No global optimum outside the
 * supplied candidate set is asserted. */
export function verifyDistributedBellBufferArchitectureFrontier(
  input: DistributedBellBufferArchitectureFrontierRequest,
  claimed: DistributedBellBufferArchitectureFrontierReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed);
  if (
    !Number.isSafeInteger(r.maximumCandidates) ||
    r.maximumCandidates < 1 ||
    r.maximumCandidates > 64 ||
    r.candidates.length < 1 ||
    r.candidates.length > 64
  )
    throw new RangeError('Invalid bounded architecture replay');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (r.candidates.length > r.maximumCandidates || r.candidates.length !== c.candidateRows.length)
    return mismatch('candidate cap or census differs');
  const reference = r.candidates[0]!.model,
    context = JSON.stringify([
      reference.timing.gates,
      reference.minimumConsumedPairFidelity,
      reference.maximumIntegerBits,
    ]),
    ids = new Set<string>();
  const admitted = [];
  for (const [i, x] of r.candidates.entries()) {
    const row = c.candidateRows[i]!;
    if (
      x.id !== row.id ||
      !x.id ||
      x.id.length > 128 ||
      ids.has(x.id) ||
      JSON.stringify([
        x.model.timing.gates,
        x.model.minimumConsumedPairFidelity,
        x.model.maximumIntegerBits,
      ]) !== context
    )
      return mismatch('candidate identity or matched context differs');
    ids.add(x.id);
    const replay = verifyDistributedBellDemandPlanningArtifact(
      { ...r.caps, model: x.model },
      row.proof,
    );
    if (JSON.stringify(replay) !== JSON.stringify(row.replay))
      return mismatch('candidate plan replay differs');
    if (replay.certificate?.admitted) admitted.push({ id: x.id, ...replay.certificate.metrics });
  }
  const dominated = new Set<string>();
  for (const a of admitted)
    for (const b of admitted) {
      const noWorse =
        a.makespanTicks <= b.makespanTicks &&
        a.memoryAllocationPerNode <= b.memoryAllocationPerNode &&
        a.totalEntanglementWaitTicks <= b.totalEntanglementWaitTicks &&
        a.totalCommunicationQueueWaitTicks <= b.totalCommunicationQueueWaitTicks;
      const strict =
        a.makespanTicks < b.makespanTicks ||
        a.memoryAllocationPerNode < b.memoryAllocationPerNode ||
        a.totalEntanglementWaitTicks < b.totalEntanglementWaitTicks ||
        a.totalCommunicationQueueWaitTicks < b.totalCommunicationQueueWaitTicks;
      if (noWorse && strict) dominated.add(b.id);
    }
  const frontier = admitted
      .filter((x) => !dominated.has(x.id))
      .sort(
        (a, b) =>
          a.makespanTicks - b.makespanTicks ||
          a.memoryAllocationPerNode - b.memoryAllocationPerNode ||
          a.totalEntanglementWaitTicks - b.totalEntanglementWaitTicks ||
          a.totalCommunicationQueueWaitTicks - b.totalCommunicationQueueWaitTicks ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      ),
    selected = frontier[0]?.id ?? null;
  if (
    !Object.is(p.status, 'certified-distributed-Bell-buffer-architecture-frontier') ||
    !Object.is(p.scope, 'finite-matched-distributed-Bell-buffer-architecture-frontier') ||
    JSON.stringify([
      c.frontier,
      c.selectedId,
      c.allDeclaredCandidatesVisited,
      c.globallyOptimalNetworkEstablished,
      c.hardwareExecuted,
    ]) !== JSON.stringify([frontier, selected, true, false, false])
  )
    return mismatch('frontier or deterministic selected ID differs');
  return {
    status: 'verified-distributed-Bell-buffer-architecture-frontier' as const,
    certificate: { frontier, selectedId: selected, hardwareExecuted: false as const },
  };
}
