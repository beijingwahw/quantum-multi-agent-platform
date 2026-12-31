import {
  compileDistributedBellDemandPlanningArtifact,
  type DistributedBellDemandPlanningArtifactRequest,
} from '../core/qpu/distributed-bell-demand-planning-artifact.js';
import { verifyDistributedBellDemandPlanningArtifact } from '../core/qpu/distributed-bell-demand-planning-artifact-replay.js';
import type { DistributedBellDemandOutcomeGateRequest } from './distributed-bell-demand-outcome-gate.js';
export interface DistributedBellBufferArchitectureFrontierRequest {
  readonly candidates: ReadonlyArray<{
    readonly id: string;
    readonly model: DistributedBellDemandOutcomeGateRequest;
  }>;
  readonly caps: Omit<DistributedBellDemandPlanningArtifactRequest, 'model'>;
  readonly maximumCandidates: number;
}
/** Compare a finite declared set of matched circuit/quality models under
 * shared caps. Return the full nondominated time/memory/wait frontier,
 * not a universal network optimum or empirical hardware evidence. */
export function certifyDistributedBellBufferArchitectureFrontier(
  input: DistributedBellBufferArchitectureFrontierRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-matched-distributed-Bell-buffer-architecture-frontier' as const;
  if (
    !Number.isSafeInteger(r.maximumCandidates) ||
    r.maximumCandidates < 1 ||
    r.maximumCandidates > 64 ||
    r.candidates.length < 1 ||
    r.candidates.length > 64
  )
    throw new RangeError('Invalid bounded architecture candidates');
  if (r.candidates.length > r.maximumCandidates)
    return {
      status: 'distributed-Bell-architecture-candidate-cap-withheld' as const,
      scope,
      certificate: null,
    };
  const first = r.candidates[0]!.model,
    context = JSON.stringify([
      first.timing.gates,
      first.minimumConsumedPairFidelity,
      first.maximumIntegerBits,
    ]),
    ids = new Set<string>(),
    rows = [];
  for (const candidate of r.candidates) {
    if (!candidate.id || candidate.id.length > 128 || ids.has(candidate.id))
      throw new RangeError('Invalid or duplicate architecture ID');
    ids.add(candidate.id);
    if (
      JSON.stringify([
        candidate.model.timing.gates,
        candidate.model.minimumConsumedPairFidelity,
        candidate.model.maximumIntegerBits,
      ]) !== context
    )
      return {
        status: 'distributed-Bell-architecture-incomparable-context-withheld' as const,
        scope,
        certificate: null,
      };
    const req = { ...r.caps, model: candidate.model },
      proof = compileDistributedBellDemandPlanningArtifact(req),
      replay = verifyDistributedBellDemandPlanningArtifact(req, proof);
    rows.push({ id: candidate.id, proof, replay });
  }
  const admitted = rows.flatMap((x) =>
    x.replay.certificate?.admitted ? [{ id: x.id, ...x.replay.certificate.metrics }] : [],
  );
  const vector = (x: (typeof admitted)[number]) => [
      x.makespanTicks,
      x.memoryAllocationPerNode,
      x.totalEntanglementWaitTicks,
      x.totalCommunicationQueueWaitTicks,
    ],
    dominates = (a: (typeof admitted)[number], b: (typeof admitted)[number]) => {
      const x = vector(a),
        y = vector(b);
      return x.every((n, i) => n <= y[i]!) && x.some((n, i) => n < y[i]!);
    };
  const frontier = admitted
    .filter((x) => !admitted.some((y) => dominates(y, x)))
    .sort((a, b) => {
      const x = vector(a),
        y = vector(b);
      for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  return {
    status: 'certified-distributed-Bell-buffer-architecture-frontier' as const,
    scope,
    certificate: {
      candidateRows: rows,
      frontier,
      selectedId: frontier[0]?.id ?? null,
      allDeclaredCandidatesVisited: true as const,
      globallyOptimalNetworkEstablished: false as const,
      hardwareExecuted: false as const,
    },
  };
}
