import { createHash } from 'node:crypto';
import type {
  planCircuitBoundaryElasticSimulation,
  CircuitBoundaryElasticSimulationRequest,
} from './circuit-boundary-elastic-simulation-plan.js';
export type CircuitBoundaryElasticSimulationReport = ReturnType<
  typeof planCircuitBoundaryElasticSimulation
>;
/** Independent bounded exhaustive route replay rather than DP dominance.
 * Sum node-ticks explicitly, check circuit boundaries and deadline,
 * reconstruct reachable node/time labels and compare baseline and optimum. */
export function verifyCircuitBoundaryElasticSimulation(
  input: CircuitBoundaryElasticSimulationRequest,
  claimed: CircuitBoundaryElasticSimulationReport,
  maxReplayPaths: number,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    pow2 = (x: number) => safe(x, 1, 1024) && (x & (x - 1)) === 0,
    boundary = (x: { stateDestroyed: boolean; resultsPersisted: boolean }) =>
      typeof x.stateDestroyed === 'boolean' && typeof x.resultsPersisted === 'boolean';
  if (
    !pow2(r.maxNodes) ||
    !pow2(r.initialNodes) ||
    r.initialNodes > r.maxNodes ||
    !safe(r.deadlineTicks, 1, 1_000_000) ||
    !safe(r.resizeTicks, 0, 1_000_000) ||
    !safe(r.circuits.length, 1, 128) ||
    !safe(r.maxDpLabels, 1, 1_000_000) ||
    !safe(maxReplayPaths, 1, 1_000_000) ||
    !boundary(r.initialBoundary) ||
    new Set(r.circuits.map((x) => x.id)).size !== r.circuits.length
  )
    throw new RangeError('Invalid elastic replay request');
  for (const c of r.circuits) {
    if (
      typeof c.id !== 'string' ||
      !c.id.trim() ||
      !pow2(c.minimumNodes) ||
      !boundary(c.completedBoundary) ||
      !safe(c.runtimeOptions.length, 1, 11) ||
      new Set(c.runtimeOptions.map((o) => o.nodes)).size !== c.runtimeOptions.length ||
      c.runtimeOptions.some(
        (o) =>
          !pow2(o.nodes) ||
          o.nodes < c.minimumNodes ||
          o.nodes > r.maxNodes ||
          !safe(o.durationTicks, 1, 1_000_000),
      )
    )
      throw new RangeError('Invalid replay circuit runtime menu');
  }
  if (!p.certificate) return { status: 'producer-withheld' as const, certificate: null };
  const c = p.certificate,
    paths = r.circuits.reduce((s, x) => s * BigInt(x.runtimeOptions.length), 1n);
  if (paths > BigInt(maxReplayPaths))
    return { status: 'elastic-route-replay-budget-exhausted' as const, certificate: null };
  type Step = {
    circuitId: string;
    nodes: number;
    resizeTicks: number;
    resizeNodeTicks: string;
    durationTicks: number;
    startTick: number;
    endTick: number;
  };
  type Result = { totalNodeTicks: string; finishTick: number; steps: Step[] };
  const labels = Array.from({ length: r.circuits.length }, () => new Set<string>()),
    state: { best: Result | null } = { best: null },
    prefer = (a: Result, b: Result) => {
      const ca = BigInt(a.totalNodeTicks),
        cb = BigInt(b.totalNodeTicks);
      if (ca !== cb) return ca < cb;
      if (a.finishTick !== b.finishTick) return a.finishTick < b.finishTick;
      for (const [i, v] of a.steps.entries())
        if (v.nodes !== b.steps[i]!.nodes) return v.nodes < b.steps[i]!.nodes;
      return false;
    };
  function evaluate(nodes: number[], recordLabels: boolean): Result | null {
    let node = r.initialNodes,
      time = 0,
      cost = 0n;
    const steps: Step[] = [];
    for (const [i, allocation] of nodes.entries()) {
      const circuit = r.circuits[i]!,
        opt = circuit.runtimeOptions.find((o) => o.nodes === allocation);
      if (!opt) return null;
      const changed = allocation !== node,
        prior = i === 0 ? r.initialBoundary : r.circuits[i - 1]!.completedBoundary;
      if (changed && (!prior.stateDestroyed || !prior.resultsPersisted)) return null;
      const resize = changed ? r.resizeTicks : 0,
        start = time + resize,
        end = start + opt.durationTicks;
      if (end > r.deadlineTicks) return null;
      const rc = BigInt(Math.max(node, allocation)) * BigInt(resize);
      cost += rc + BigInt(allocation) * BigInt(opt.durationTicks);
      steps.push({
        circuitId: circuit.id,
        nodes: allocation,
        resizeTicks: resize,
        resizeNodeTicks: rc.toString(),
        durationTicks: opt.durationTicks,
        startTick: start,
        endTick: end,
      });
      time = end;
      node = allocation;
      if (recordLabels) labels[i]!.add(JSON.stringify([node, time]));
    }
    return { totalNodeTicks: cost.toString(), finishTick: time, steps };
  }
  for (let i = 0; i < Number(paths); i++) {
    let v = i;
    const nodes: number[] = [];
    for (let j = r.circuits.length - 1; j >= 0; j--) {
      const row = r.circuits[j]!.runtimeOptions;
      nodes.unshift(row[v % row.length]!.nodes);
      v = Math.floor(v / row.length);
    }
    const a = evaluate(nodes, true);
    if (a !== null && (state.best === null || prefer(a, state.best))) state.best = a;
  }
  const hold = evaluate(
      r.circuits.map(() => r.initialNodes),
      false,
    ),
    greedy = evaluate(
      r.circuits.map((x) => Math.min(...x.runtimeOptions.map((o) => o.nodes))),
      false,
    ),
    count = 1 + labels.reduce((s, x) => s + x.size, 0),
    digest = createHash('sha256')
      .update(JSON.stringify([r, state.best, hold, greedy, count]))
      .digest('hex');
  if (
    count > r.maxDpLabels ||
    JSON.stringify([
      c.modelDigest,
      c.optimal,
      c.holdInitialBaseline,
      c.immediateSmallestBaseline,
      c.dpLabels,
      c.onlyCircuitBoundaries,
      c.liveStateRedistributionModelled,
      c.hardwareExecutionEstablished,
    ]) !== JSON.stringify([digest, state.best, hold, greedy, count, true, false, false])
  )
    return { status: 'proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-exact-elastic-simulation-plan' as const,
    certificate: {
      modelDigest: digest,
      pathsEnumerated: Number(paths),
      optimal: state.best,
      dpLabels: count,
      hardwareExecutionEstablished: false as const,
    },
  };
}
