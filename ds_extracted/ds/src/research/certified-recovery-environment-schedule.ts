import {
  certifyLogicalCircuitLedger,
  type CertifiedLogicalCircuitLedgerRequest,
} from './certified-logical-circuit-ledger.js';

export interface CertifiedRecoveryEnvironmentScheduleRequest {
  readonly programs: ReadonlyArray<{
    readonly id: string;
    readonly circuit: CertifiedLogicalCircuitLedgerRequest;
    readonly stageDurationCycles: readonly number[];
  }>;
  readonly sharedEnvironmentQubits: number;
  readonly maxHorizonCycles: number;
  readonly maxStates: number;
  readonly maxTransitions: number;
  readonly maxTotalWork: number;
  /** Disable only for the independent unpruned exact baseline. */
  readonly useRemainingWorkBound?: boolean;
}

/** Exact bounded integer-clock schedule for independent certified logical
 * programs sharing a reusable recovery environment. Entire declared stage
 * intervals reserve the computed environment footprint, with reset at end.
 * Breadth-first search over next stage and remaining time proves earliest
 * completion within this model; no physical gate-duration inference. */
export function scheduleCertifiedRecoveryEnvironments(
  input: CertifiedRecoveryEnvironmentScheduleRequest,
) {
  const r = structuredClone(input),
    P = r.programs.length,
    ids = new Set<string>();
  const safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (
    !safe(P, 1, 4) ||
    !safe(r.sharedEnvironmentQubits, 0, 64) ||
    !safe(r.maxHorizonCycles, 1, 512) ||
    !safe(r.maxStates, 1, 100000) ||
    !safe(r.maxTransitions, 1, 2000000) ||
    !safe(r.maxTotalWork, 1, 200000000)
  )
    throw new RangeError('Invalid bounded recovery environment schedule');
  let stages = 0,
    reservedWork = (P + 1) * (r.maxStates + r.maxTransitions);
  for (const p of r.programs) {
    if (
      typeof p.id !== 'string' ||
      !p.id.trim() ||
      ids.has(p.id) ||
      p.stageDurationCycles.length !== p.circuit.gates.length ||
      p.stageDurationCycles.some((d) => !safe(d, 1, 64)) ||
      !safe(p.circuit.maxWork, 1, 100000000)
    )
      throw new RangeError('Invalid declared certified recovery program or durations');
    ids.add(p.id);
    stages += p.stageDurationCycles.length;
    reservedWork += p.circuit.maxWork;
  }
  reservedWork += r.maxHorizonCycles * stages;
  const scope =
    'exact-integer-clock-independent-programs-constructed-recovery-environment-only-not-physical-circuit' as const;
  if (stages > 20 || reservedWork > r.maxTotalWork)
    return { status: 'work-budget-exhausted' as const, scope, reservedWork, schedule: null };
  const details = r.programs.map((p) => certifyLogicalCircuitLedger(p.circuit));
  if (details.some((d) => d.status !== 'exact-logical-circuit-certified'))
    return { status: 'program-not-certified' as const, scope, reservedWork, schedule: null };
  const env = details.map((d) => {
    if (d.status !== 'exact-logical-circuit-certified')
      throw new Error('Missing completed circuit ledger');
    return d.ledger.stages.map((s) => {
      if (s.result.status !== 'exact-intended-logical-channel-certified')
        throw new Error('Missing certified environment footprint');
      return s.result.recovery.recovery.minimumEnvironmentQubits;
    });
  });
  if (env.some((row) => row.some((q) => q > r.sharedEnvironmentQubits)))
    return {
      status: 'environment-capacity-infeasible' as const,
      scope,
      reservedWork,
      schedule: null,
    };
  type Node = {
    next: number[];
    remaining: number[];
    tick: number;
    parent: Node | null;
    started: number;
  };
  const root: Node = {
    next: Array<number>(P).fill(0),
    remaining: Array<number>(P).fill(0),
    tick: 0,
    parent: null,
    started: 0,
  };
  const suffix = env.map((row, i) => {
    const duration = Array<number>(row.length + 1).fill(0),
      volume = Array<number>(row.length + 1).fill(0);
    for (let j = row.length - 1; j >= 0; j--) {
      const d = r.programs[i]!.stageDurationCycles[j]!;
      duration[j] = duration[j + 1]! + d;
      volume[j] = volume[j + 1]! + d * row[j]!;
    }
    return { duration, volume };
  });
  const lowerBound = (v: Node) => {
    let critical = 0,
      volume = 0;
    for (let i = 0; i < P; i++) {
      const j = v.next[i]!,
        remaining = v.remaining[i]!,
        future = j + (remaining > 0 ? 1 : 0);
      critical = Math.max(critical, remaining + suffix[i]!.duration[future]!);
      volume += suffix[i]!.volume[future]! + (remaining > 0 ? remaining * env[i]![j]! : 0);
    }
    const capacity = r.sharedEnvironmentQubits;
    return Math.max(critical, capacity === 0 ? 0 : Math.ceil(volume / capacity));
  };
  const prunedAtHorizon = (v: Node) =>
    r.useRemainingWorkBound !== false && v.tick + lowerBound(v) > r.maxHorizonCycles;
  const key = (v: Node) => JSON.stringify([v.next, v.remaining]);
  const seen = new Set([key(root)]);
  let layer = [root],
    transitions = 0,
    states = 1,
    prunedByAdmissibleHorizonBound = 0,
    finish: Node | null = null;
  const complete = (v: Node) => v.next.every((j, i) => j === env[i]!.length);
  for (let tick = 0; tick < r.maxHorizonCycles && layer.length > 0 && finish === null; tick++) {
    const nextLayer: Node[] = [];
    for (const state of layer) {
      if (prunedAtHorizon(state)) {
        prunedByAdmissibleHorizonBound++;
        continue;
      }
      const ready = state.next.reduce(
        (mask, j, i) => (state.remaining[i] === 0 && j < env[i]!.length ? mask | (1 << i) : mask),
        0,
      );
      const occupied = state.remaining.reduce(
        (sum, t, i) => sum + (t > 0 ? env[i]![state.next[i]!]! : 0),
        0,
      );
      for (let start = ready; ; start = (start - 1) & ready) {
        if (transitions === r.maxTransitions)
          return {
            status: 'schedule-search-budget-exhausted' as const,
            scope,
            reservedWork,
            schedule: null,
          };
        transitions++;
        let need = occupied;
        for (let i = 0; i < P; i++) if (start & (1 << i)) need += env[i]![state.next[i]!]!;
        if (
          need <= r.sharedEnvironmentQubits &&
          (start !== 0 || state.remaining.some((v) => v > 0))
        ) {
          const next = [...state.next],
            remaining = [...state.remaining];
          for (let i = 0; i < P; i++) {
            if (start & (1 << i)) remaining[i] = r.programs[i]!.stageDurationCycles[next[i]!]!;
            if (remaining[i]! > 0) {
              remaining[i]!--;
              if (remaining[i] === 0) next[i]!++;
            }
          }
          const node: Node = { next, remaining, tick: tick + 1, parent: state, started: start };
          if (complete(node)) {
            if (states === r.maxStates)
              return {
                status: 'schedule-search-budget-exhausted' as const,
                scope,
                reservedWork,
                schedule: null,
              };
            states++;
            finish = node;
            break;
          }
          const k = key(node);
          if (prunedAtHorizon(node)) prunedByAdmissibleHorizonBound++;
          else if (!seen.has(k)) {
            if (states === r.maxStates)
              return {
                status: 'schedule-search-budget-exhausted' as const,
                scope,
                reservedWork,
                schedule: null,
              };
            seen.add(k);
            states++;
            nextLayer.push(node);
          }
        }
        if (start === 0) break;
      }
      if (finish !== null) break;
    }
    layer = nextLayer;
  }
  if (finish === null)
    return {
      status: 'declared-horizon-infeasible' as const,
      scope,
      reservedWork,
      transitions,
      prunedByAdmissibleHorizonBound,
      schedule: null,
    };
  const rows: Array<{
    programId: string;
    stage: number;
    startCycle: number;
    endCycle: number;
    environmentQubits: number;
  }> = [];
  let cursor: Node = finish;
  while (cursor.parent !== null) {
    const prev: Node = cursor.parent;
    for (let i = 0; i < P; i++)
      if (cursor.started & (1 << i)) {
        const j = prev.next[i]!;
        rows.push({
          programId: r.programs[i]!.id,
          stage: j,
          startCycle: prev.tick,
          endCycle: prev.tick + r.programs[i]!.stageDurationCycles[j]!,
          environmentQubits: env[i]![j]!,
        });
      }
    cursor = prev;
  }
  rows.sort(
    (x, y) =>
      x.startCycle - y.startCycle || x.programId.localeCompare(y.programId) || x.stage - y.stage,
  );
  if (rows.length !== stages) throw new Error('Recovery schedule stage population mismatch');
  for (const [i, p] of r.programs.entries()) {
    const own = rows.filter((x) => x.programId === p.id).sort((x, y) => x.stage - y.stage);
    if (
      own.length !== env[i]!.length ||
      own.some(
        (x, j) =>
          x.stage !== j ||
          x.endCycle - x.startCycle !== p.stageDurationCycles[j] ||
          x.environmentQubits !== env[i]![j] ||
          (j > 0 && x.startCycle < own[j - 1]!.endCycle),
      )
    )
      throw new Error('Recovery schedule precedence or resource replay mismatch');
  }
  let peak = 0,
    volume = 0;
  for (let t = 0; t < finish.tick; t++) {
    const used = rows.reduce(
      (s, x) => s + (x.startCycle <= t && t < x.endCycle ? x.environmentQubits : 0),
      0,
    );
    peak = Math.max(peak, used);
    volume += used;
    if (used > r.sharedEnvironmentQubits)
      throw new Error('Recovery environment capacity replay mismatch');
  }
  if (Math.max(...rows.map((x) => x.endCycle)) !== finish.tick)
    throw new Error('Recovery schedule makespan replay mismatch');
  return {
    status: 'minimum-declared-makespan-certified' as const,
    scope,
    reservedWork,
    schedule: {
      makespanCycles: finish.tick,
      peakEnvironmentQubits: peak,
      environmentQubitCycles: volume,
      statesVisited: states,
      transitions,
      prunedByAdmissibleHorizonBound,
      initialAdmissibleLowerBoundCycles: lowerBound(root),
      stageEnvironmentQubits: env,
      operations: rows,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}
