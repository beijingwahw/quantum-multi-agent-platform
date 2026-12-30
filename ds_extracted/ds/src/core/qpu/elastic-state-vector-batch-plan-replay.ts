import { createHash } from 'node:crypto';
import { verifyStateVectorNodeMemoryMenu } from '../../research/state-vector-node-memory-menu-replay.js';
import { verifyCircuitBoundaryElasticSimulation } from '../../research/circuit-boundary-elastic-simulation-plan-replay.js';
import type {
  compileElasticStateVectorBatchPlan,
  ElasticStateVectorBatchPlanRequest,
} from './elastic-state-vector-batch-plan.js';
export type ElasticStateVectorBatchPlanReport = ReturnType<
  typeof compileElasticStateVectorBatchPlan
>;
/** Independent core artifact replay: recompute memory admissions and
 * exact allowable runtime menu from the original declaration before
 * replaying the node-time plan and binding its artifact digest. */
export function verifyElasticStateVectorBatchPlan(
  input: ElasticStateVectorBatchPlanRequest,
  claimed: ElasticStateVectorBatchPlanReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    maxNodes = 2 ** r.memory.maxNodePower;
  if (
    !Number.isSafeInteger(r.memory.maxNodePower) ||
    r.memory.maxNodePower < 0 ||
    r.memory.maxNodePower > 10
  )
    throw new RangeError('Invalid elastic batch replay node power');
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (c.memoryProofs.length !== r.circuits.length) return mismatch('memory proof count mismatch');
  const circuits = [];
  for (const [i, original] of r.circuits.entries()) {
    if (
      original.runtimeOptions.length < 1 ||
      new Set(original.runtimeOptions.map((x) => x.nodes)).size !==
        original.runtimeOptions.length ||
      original.runtimeOptions.some(
        (x) =>
          !Number.isSafeInteger(x.nodes) ||
          x.nodes < 1 ||
          x.nodes > maxNodes ||
          (x.nodes & (x.nodes - 1)) !== 0 ||
          !Number.isSafeInteger(x.durationTicks) ||
          x.durationTicks < 1 ||
          x.durationTicks > 1_000_000,
      )
    )
      throw new RangeError('Invalid replay runtime declaration');
    const m = c.memoryProofs[i]!,
      replay = verifyStateVectorNodeMemoryMenu({ ...r.memory, qubits: original.qubits }, m.proof);
    if (!replay.certificate || replay.certificate.minimumAdmittedNodes === null)
      return { status: 'elastic-batch-memory-replay-withheld' as const, certificate: null };
    if (m.circuitId !== original.id || JSON.stringify(m.replay) !== JSON.stringify(replay))
      return mismatch('memory proof identity differs');
    const runtimeOptions = original.runtimeOptions.filter((x) =>
      replay.certificate.admittedNodes.includes(x.nodes),
    );
    if (runtimeOptions.length === 0)
      return mismatch('memory filtering eliminated claimed circuit menu');
    circuits.push({
      id: original.id,
      minimumNodes: replay.certificate.minimumAdmittedNodes,
      runtimeOptions,
      completedBoundary: original.completedBoundary,
    });
  }
  const req = {
      initialNodes: r.initialNodes,
      maxNodes,
      deadlineTicks: r.deadlineTicks,
      resizeTicks: r.resizeTicks,
      initialBoundary: r.initialBoundary,
      circuits,
      maxDpLabels: r.maxDpLabels,
    },
    replay = verifyCircuitBoundaryElasticSimulation(req, c.plan, r.maxReplayPaths);
  if (!replay.certificate?.optimal)
    return { status: 'elastic-batch-plan-replay-withheld' as const, certificate: null };
  const digest = createHash('sha256')
    .update(JSON.stringify([r, c.memoryProofs, replay.certificate.modelDigest]))
    .digest('hex');
  if (
    JSON.stringify([
      c.artifactDigest,
      c.planRequest,
      c.independentReplay,
      c.selected,
      c.physicalMemoryProvisioned,
      c.simulationExecuted,
    ]) !== JSON.stringify([digest, req, replay, replay.certificate.optimal, false, false])
  )
    return mismatch('elastic plan artifact identity or memory-filtered runtime menu mismatch');
  return {
    status: 'verified-elastic-state-vector-batch-plan-artifact' as const,
    certificate: {
      artifactDigest: digest,
      selected: replay.certificate.optimal,
      physicalMemoryProvisioned: false as const,
      simulationExecuted: false as const,
    },
  };
}
