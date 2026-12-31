import { createHash } from 'node:crypto';
import { compileFixedIntervalGuardedCliffordT } from './fixed-interval-guarded-clifford-t-compile.js';
import type {
  scheduleFixedIntervalGuardedCliffordT,
  FixedIntervalGuardedCliffordTScheduleRequest,
  ExactGuardedCliffordTArtifact,
  GuardedWireSchedulePolicy,
} from './fixed-interval-guarded-clifford-t-schedule.js';
export type FixedIntervalGuardedCliffordTScheduleReport = ReturnType<
  typeof scheduleFixedIntervalGuardedCliffordT
>;
const scope = 'independent-compiled-wire-DAG-timing-and-typed-magic-demand-replay' as const;
export function verifyExactGuardedCliffordTWireArtifact(
  input: ExactGuardedCliffordTArtifact,
  policy: GuardedWireSchedulePolicy,
  claimed: FixedIntervalGuardedCliffordTScheduleReport,
  maxReplayGates: number,
) {
  const v = structuredClone(input),
    r = structuredClone(policy),
    p = structuredClone(claimed);
  if (!Number.isSafeInteger(maxReplayGates) || maxReplayGates < 1 || maxReplayGates > 100000)
    throw new RangeError('Invalid Clifford T schedule replay budget');
  if (p.status !== 'scheduled-exact')
    return { status: 'claimed-schedule-withheld' as const, scope, certificate: null };
  const c = p.certificate,
    n = v.dataQubits + v.cleanAncillas;
  const mismatch = (reason: string) => ({
    status: 'proof-mismatch' as const,
    scope,
    reason,
    certificate: null,
  });
  const digest = createHash('sha256')
    .update(JSON.stringify([v.modelDigest, v.order, v.gates, r.durations]))
    .digest('hex');
  if (
    c.modelDigest !== v.modelDigest ||
    c.programDigest !== digest ||
    c.rows.length !== v.gates.length ||
    c.rows.length > r.maxScheduledGates ||
    c.dataQubits !== v.dataQubits ||
    c.cleanAncillas !== v.cleanAncillas ||
    c.logicalQubits !== n ||
    c.order.length !== v.order.length ||
    c.order.some((a, i) => a !== v.order[i]) ||
    c.globalPhasePiOver8Units !== v.globalPhasePiOver8Units
  )
    return mismatch('original circuit identity or gate population');
  const last = new Map<number, number>(),
    magic = new Map<number, { t: number; tdg: number }>();
  let serial = 0n,
    makespan = 0;
  for (const [i, row] of c.rows.entries()) {
    if (i === maxReplayGates)
      return { status: 'gate-replay-work-exhausted' as const, scope, certificate: null };
    const g = v.gates[i]!,
      wires = g.kind === 'cx' ? [g.control, g.target] : [g.target],
      deps = [
        ...new Set(wires.map((w) => last.get(w)).filter((w): w is number => w !== undefined)),
      ].sort((a, b) => a - b);
    const duration = r.durations[g.kind];
    if (!Number.isSafeInteger(duration) || duration < 1)
      throw new RangeError('Invalid original gate duration');
    const start = deps.reduce((m, j) => Math.max(m, c.rows[j]!.end), 0),
      end = start + duration;
    if (
      row.id !== i ||
      JSON.stringify(row.gate) !== JSON.stringify(g) ||
      JSON.stringify(row.wires) !== JSON.stringify(wires) ||
      JSON.stringify(row.predecessors) !== JSON.stringify(deps) ||
      row.start !== start ||
      row.end !== end ||
      !Number.isSafeInteger(end) ||
      end > r.maxTimelineTicks
    )
      return mismatch('original gate wire dependency or critical path timing');
    for (const w of wires) last.set(w, i);
    makespan = Math.max(makespan, end);
    serial += BigInt(duration);
    if (g.kind === 't' || g.kind === 'tdg') {
      const x = magic.get(start) ?? { t: 0, tdg: 0 };
      x[g.kind]++;
      magic.set(start, x);
    }
  }
  const expected = [...magic]
    .sort((a, b) => a[0] - b[0])
    .map(([tick, v]) => ({ tick, t: v.t, tdg: v.tdg, total: v.t + v.tdg }));
  if (
    c.makespanTicks !== makespan ||
    c.serialTicks !== serial.toString() ||
    c.tCount !== v.resources.tCount ||
    JSON.stringify(c.magicDemand) !== JSON.stringify(expected)
  )
    return mismatch('forged resource or typed magic demand summary');
  return {
    status: 'verified-exact-schedule' as const,
    scope,
    certificate: {
      modelDigest: c.modelDigest,
      programDigest: digest,
      gates: c.rows.length,
      logicalQubits: n,
      makespanTicks: makespan,
      magicDemand: expected,
      tCount: c.tCount,
      quantumAdvantageClaimAllowed: false as const,
    },
  };
}

/** Independently reconstruct the original pair-guarded artifact, then replay its wire DAG. */
export function verifyFixedIntervalGuardedCliffordTSchedule(
  input: FixedIntervalGuardedCliffordTScheduleRequest,
  claimed: FixedIntervalGuardedCliffordTScheduleReport,
  maxReplayGates: number,
) {
  const r = structuredClone(input);
  if (claimed.status !== 'scheduled-exact')
    return { status: 'claimed-schedule-withheld' as const, scope, certificate: null };
  const source = compileFixedIntervalGuardedCliffordT(r);
  if (source.certificate === null)
    return { status: 'original-compilation-withheld' as const, scope, certificate: null };
  return verifyExactGuardedCliffordTWireArtifact(source.certificate, r, claimed, maxReplayGates);
}
