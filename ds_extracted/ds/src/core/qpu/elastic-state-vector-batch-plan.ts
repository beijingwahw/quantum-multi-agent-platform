import { createHash } from 'node:crypto';
import {
  certifyStateVectorNodeMemoryMenu,
  type StateVectorNodeMemoryMenuRequest,
} from '../../research/state-vector-node-memory-menu.js';
import { verifyStateVectorNodeMemoryMenu } from '../../research/state-vector-node-memory-menu-replay.js';
import {
  planCircuitBoundaryElasticSimulation,
  type CircuitBoundaryElasticSimulationRequest,
} from '../../research/circuit-boundary-elastic-simulation-plan.js';
import { verifyCircuitBoundaryElasticSimulation } from '../../research/circuit-boundary-elastic-simulation-plan-replay.js';
export interface ElasticStateVectorBatchPlanRequest extends Omit<
  CircuitBoundaryElasticSimulationRequest,
  'circuits' | 'maxNodes'
> {
  readonly memory: Omit<StateVectorNodeMemoryMenuRequest, 'qubits'>;
  readonly circuits: ReadonlyArray<{
    readonly id: string;
    readonly qubits: number;
    readonly runtimeOptions: ReadonlyArray<{
      readonly nodes: number;
      readonly durationTicks: number;
    }>;
    readonly completedBoundary: CircuitBoundaryElasticSimulationRequest['initialBoundary'];
  }>;
  readonly maxReplayPaths: number;
}
/** Core planner binds independently verified state-vector memory menus to
 * circuit-boundary allocation hysteresis and independently replayed exact
 * timing/cost selection. Runtime and resize times are declared, not measured. */
export function compileElasticStateVectorBatchPlan(input: ElasticStateVectorBatchPlanRequest) {
  const r = structuredClone(input),
    scope = 'verified-elastic-state-vector-batch-planning-artifact-no-hardware-execution' as const,
    maxNodes = 2 ** r.memory.maxNodePower;
  if (
    !Number.isSafeInteger(r.memory.maxNodePower) ||
    r.memory.maxNodePower < 0 ||
    r.memory.maxNodePower > 10
  )
    throw new RangeError('Core elastic batch node menu cap exceeds supported planner');
  const memoryProofs = [],
    circuits = [];
  for (const c of r.circuits) {
    if (
      c.runtimeOptions.length < 1 ||
      new Set(c.runtimeOptions.map((x) => x.nodes)).size !== c.runtimeOptions.length ||
      c.runtimeOptions.some(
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
      throw new RangeError('Invalid elastic runtime option declaration');
    const req = { ...r.memory, qubits: c.qubits },
      proof = certifyStateVectorNodeMemoryMenu(req),
      replay = verifyStateVectorNodeMemoryMenu(req, proof);
    if (!replay.certificate)
      return { status: 'elastic-batch-memory-proof-withheld' as const, scope, certificate: null };
    const minimum = replay.certificate.minimumAdmittedNodes;
    if (minimum === null)
      return {
        status: 'elastic-batch-no-memory-feasible-allocation' as const,
        scope,
        certificate: null,
      };
    const runtimeOptions = c.runtimeOptions.filter((x) =>
      replay.certificate.admittedNodes.includes(x.nodes),
    );
    if (runtimeOptions.length === 0)
      return {
        status: 'elastic-batch-no-admitted-runtime-option' as const,
        scope,
        certificate: null,
      };
    memoryProofs.push({ circuitId: c.id, proof, replay });
    circuits.push({
      id: c.id,
      minimumNodes: minimum,
      runtimeOptions,
      completedBoundary: c.completedBoundary,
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
    plan = planCircuitBoundaryElasticSimulation(req),
    replay = verifyCircuitBoundaryElasticSimulation(req, plan, r.maxReplayPaths);
  if (!replay.certificate)
    return { status: 'elastic-batch-plan-replay-withheld' as const, scope, certificate: null };
  if (replay.certificate.optimal === null)
    return { status: 'elastic-batch-deadline-infeasible' as const, scope, certificate: null };
  return {
    status: 'compiled-verified-elastic-state-vector-batch-plan' as const,
    scope,
    certificate: {
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, memoryProofs, replay.certificate.modelDigest]))
        .digest('hex'),
      memoryProofs,
      planRequest: req,
      plan,
      independentReplay: replay,
      selected: replay.certificate.optimal,
      physicalMemoryProvisioned: false as const,
      simulationExecuted: false as const,
    },
  };
}
