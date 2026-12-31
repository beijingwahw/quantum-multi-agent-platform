import { createHash } from 'node:crypto';
export interface CircuitBoundaryElasticSimulationRequest {
  readonly initialNodes: number;
  readonly maxNodes: number;
  readonly deadlineTicks: number;
  readonly resizeTicks: number;
  /** No allocation change unless previous state and output are safely released. */
  readonly initialBoundary: {
    readonly stateDestroyed: boolean;
    readonly resultsPersisted: boolean;
  };
  readonly circuits: ReadonlyArray<{
    readonly id: string;
    readonly minimumNodes: number;
    readonly runtimeOptions: ReadonlyArray<{
      readonly nodes: number;
      readonly durationTicks: number;
    }>;
    readonly completedBoundary: {
      readonly stateDestroyed: boolean;
      readonly resultsPersisted: boolean;
    };
  }>;
  readonly maxDpLabels: number;
}
/** Offline circuit-boundary resource hysteresis, motivated by QuEST/DMR
 * arXiv:2610.39824 §IV-A. Resize only before a circuit with no live
 * prior state and persisted previous results, charge declared resize
 * latency at max(old,new) nodes, and minimize node-ticks under deadline. */
export function planCircuitBoundaryElasticSimulation(
  input: CircuitBoundaryElasticSimulationRequest,
) {
  const r = structuredClone(input),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    pow2 = (x: number) => safe(x, 1, 1024) && (x & (x - 1)) === 0,
    boundary = (x: { stateDestroyed: boolean; resultsPersisted: boolean }) =>
      typeof x.stateDestroyed === 'boolean' && typeof x.resultsPersisted === 'boolean',
    ready = (x: { stateDestroyed: boolean; resultsPersisted: boolean }) =>
      x.stateDestroyed && x.resultsPersisted;
  if (
    !pow2(r.maxNodes) ||
    !pow2(r.initialNodes) ||
    r.initialNodes > r.maxNodes ||
    !safe(r.deadlineTicks, 1, 1_000_000) ||
    !safe(r.resizeTicks, 0, 1_000_000) ||
    !safe(r.circuits.length, 1, 128) ||
    !safe(r.maxDpLabels, 1, 1_000_000) ||
    !boundary(r.initialBoundary) ||
    new Set(r.circuits.map((x) => x.id)).size !== r.circuits.length
  )
    throw new RangeError('Invalid bounded elastic simulation request');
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
      throw new RangeError('Invalid circuit runtime menu');
  }
  const scope = 'offline-circuit-boundary-elastic-simulation-node-tick-exact-frontier' as const;
  type Step = {
    circuitId: string;
    nodes: number;
    resizeTicks: number;
    resizeNodeTicks: string;
    durationTicks: number;
    startTick: number;
    endTick: number;
  };
  type Label = { nodes: number; time: number; cost: bigint; steps: Step[] };
  const state = { labels: 1 };
  function extend(
    prior: Label,
    i: number,
    opt: { nodes: number; durationTicks: number },
  ): Label | null {
    const circuit = r.circuits[i]!,
      changed = prior.nodes !== opt.nodes;
    if (changed && !ready(i === 0 ? r.initialBoundary : r.circuits[i - 1]!.completedBoundary))
      return null;
    const resize = changed ? r.resizeTicks : 0,
      start = prior.time + resize,
      end = start + opt.durationTicks;
    if (end > r.deadlineTicks) return null;
    const rc = BigInt(Math.max(prior.nodes, opt.nodes)) * BigInt(resize),
      cost = prior.cost + rc + BigInt(opt.nodes) * BigInt(opt.durationTicks);
    return {
      nodes: opt.nodes,
      time: end,
      cost,
      steps: [
        ...prior.steps,
        {
          circuitId: circuit.id,
          nodes: opt.nodes,
          resizeTicks: resize,
          resizeNodeTicks: rc.toString(),
          durationTicks: opt.durationTicks,
          startTick: start,
          endTick: end,
        },
      ],
    };
  }
  const lex = (a: readonly Step[], b: readonly Step[]) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) {
        const z = a[i]!.nodes - b[i]!.nodes;
        if (z !== 0) return z;
      }
      return a.length - b.length;
    },
    better = (a: Label, b: Label) =>
      a.cost < b.cost ||
      (a.cost === b.cost && (a.time < b.time || (a.time === b.time && lex(a.steps, b.steps) < 0)));
  let current: Label[] = [{ nodes: r.initialNodes, time: 0, cost: 0n, steps: [] }];
  for (const [i, c] of r.circuits.entries()) {
    const next = new Map<string, Label>();
    for (const prior of current)
      for (const opt of c.runtimeOptions) {
        const a = extend(prior, i, opt);
        if (a === null) continue;
        const key = JSON.stringify([a.nodes, a.time]),
          old = next.get(key);
        if (!old || better(a, old)) {
          if (old === undefined) {
            if (state.labels === r.maxDpLabels)
              return {
                status: 'elastic-DP-label-budget-exhausted' as const,
                scope,
                certificate: null,
              };
            state.labels++;
          }
          next.set(key, a);
        }
      }
    current = [...next.values()];
  }
  const serialize = (a: Label | null) =>
      a === null ? null : { totalNodeTicks: a.cost.toString(), finishTick: a.time, steps: a.steps },
    selected = current.reduce<Label | null>(
      (best, a) => (best === null || better(a, best) ? a : best),
      null,
    );
  function baseline(mode: 'hold-initial' | 'immediate-smallest') {
    let prior: Label = { nodes: r.initialNodes, time: 0, cost: 0n, steps: [] };
    for (const [i, c] of r.circuits.entries()) {
      const opt =
        mode === 'hold-initial'
          ? c.runtimeOptions.find((x) => x.nodes === r.initialNodes)
          : [...c.runtimeOptions].sort((a, b) => a.nodes - b.nodes)[0];
      if (!opt) return null;
      const a = extend(prior, i, opt);
      if (a === null) return null;
      prior = a;
    }
    return serialize(prior);
  }
  const optimal = serialize(selected),
    hold = baseline('hold-initial'),
    greedy = baseline('immediate-smallest');
  return {
    status:
      selected === null
        ? ('certified-no-feasible-elastic-simulation-plan' as const)
        : ('certified-optimal-elastic-simulation-plan' as const),
    scope,
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, optimal, hold, greedy, state.labels]))
        .digest('hex'),
      optimal,
      holdInitialBaseline: hold,
      immediateSmallestBaseline: greedy,
      dpLabels: state.labels,
      onlyCircuitBoundaries: true as const,
      liveStateRedistributionModelled: false as const,
      hardwareExecutionEstablished: false as const,
    },
  };
}
