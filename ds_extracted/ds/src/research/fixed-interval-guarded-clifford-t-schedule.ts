import { createHash } from 'node:crypto';
import {
  compileFixedIntervalGuardedCliffordT,
  type FixedIntervalGuardedCliffordTCompileRequest,
  type IntervalGuardedCliffordTGate,
} from './fixed-interval-guarded-clifford-t-compile.js';
export interface FixedIntervalGuardedCliffordTScheduleRequest extends FixedIntervalGuardedCliffordTCompileRequest {
  readonly durations: Readonly<Record<IntervalGuardedCliffordTGate['kind'], number>>;
  readonly maxScheduledGates: number;
  readonly maxTimelineTicks: number;
}
/** Actual compiled gate wire DAG: preserve each wire's original sequence,
 * schedule disjoint gates in parallel at their earliest legal starts. Exact
 * critical path for these declared ticks, not a routed device schedule. */
export function scheduleFixedIntervalGuardedCliffordT(
  input: FixedIntervalGuardedCliffordTScheduleRequest,
) {
  const r = structuredClone(input),
    scope = 'exact-declared-duration-compiled-Clifford-T-wire-DAG-earliest-schedule' as const;
  const common = { scope, quantumAdvantageClaimAllowed: false as const };
  const kinds = ['h', 'x', 's', 'sdg', 'cx', 't', 'tdg'] as const;
  if (
    kinds.some((k) => !Number.isSafeInteger(r.durations[k]) || r.durations[k] < 1) ||
    !Number.isSafeInteger(r.maxScheduledGates) ||
    r.maxScheduledGates < 1 ||
    r.maxScheduledGates > 100000 ||
    !Number.isSafeInteger(r.maxTimelineTicks) ||
    r.maxTimelineTicks < 1
  )
    throw new RangeError('Invalid guarded Clifford T schedule budget');
  const p = compileFixedIntervalGuardedCliffordT(r);
  if (p.certificate === null)
    return { ...common, status: 'compilation-withheld' as const, certificate: null };
  const c = p.certificate,
    n = c.dataQubits + c.cleanAncillas;
  if (c.gates.length > r.maxScheduledGates)
    return { ...common, status: 'schedule-gate-budget-exhausted' as const, certificate: null };
  const available = Array<number>(n).fill(0),
    last = Array<number | null>(n).fill(null),
    rows: Array<{
      id: number;
      gate: IntervalGuardedCliffordTGate;
      wires: number[];
      predecessors: number[];
      start: number;
      end: number;
    }> = [];
  const magic = new Map<number, { t: number; tdg: number }>();
  let serialTicks = 0n,
    makespan = 0;
  for (const [i, g] of c.gates.entries()) {
    const wires = g.kind === 'cx' ? [g.control, g.target] : [g.target];
    if (
      new Set(wires).size !== wires.length ||
      wires.some((w) => !Number.isSafeInteger(w) || w < 0 || w >= n)
    )
      throw new Error('Invalid compiled gate wire');
    const predecessors = [
      ...new Set(wires.flatMap((w) => (last[w] === null ? [] : [last[w]!]))),
    ].sort((a, b) => a - b);
    const start = Math.max(...wires.map((w) => available[w]!)),
      duration = r.durations[g.kind];
    if (start > r.maxTimelineTicks - duration)
      return {
        ...common,
        status: 'schedule-timeline-budget-exhausted' as const,
        certificate: null,
      };
    const end = start + duration;
    serialTicks += BigInt(duration);
    makespan = Math.max(makespan, end);
    for (const w of wires) {
      available[w] = end;
      last[w] = i;
    }
    rows.push({ id: i, gate: g, wires, predecessors, start, end });
    if (g.kind === 't' || g.kind === 'tdg') {
      const row = magic.get(start) ?? { t: 0, tdg: 0 };
      row[g.kind]++;
      magic.set(start, row);
    }
  }
  const magicDemand = [...magic]
    .sort((a, b) => a[0] - b[0])
    .map(([tick, counts]) => ({
      tick,
      t: counts.t,
      tdg: counts.tdg,
      total: counts.t + counts.tdg,
    }));
  if (magicDemand.reduce((s, x) => s + x.total, 0) !== c.resources.tCount)
    throw new Error('Compiled T demand reconciliation mismatch');
  const programDigest = createHash('sha256')
    .update(JSON.stringify([c.modelDigest, c.order, c.gates, r.durations]))
    .digest('hex');
  return {
    ...common,
    status: 'scheduled-exact' as const,
    certificate: {
      modelDigest: c.modelDigest,
      programDigest,
      dataQubits: c.dataQubits,
      cleanAncillas: c.cleanAncillas,
      logicalQubits: n,
      order: c.order,
      makespanTicks: makespan,
      serialTicks: serialTicks.toString(),
      rows,
      magicDemand,
      tCount: c.resources.tCount,
      globalPhasePiOver8Units: c.globalPhasePiOver8Units,
    },
  };
}
