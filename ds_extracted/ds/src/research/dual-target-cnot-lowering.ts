import { createHash } from 'node:crypto';
import type { QuantumEvidenceOrigin } from './quantum-provenance.js';
/** Exact serial CNOT-pair lowering on a declared, resource-bounded calibration.
 * Ideal CNOTNOT semantics; risk ledgers are supplied bounds, not inferred from average fidelity. */
interface Profile {
  readonly calibrationId: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly durationTicks: number;
  readonly conditionalLeakageUpperPpb: number;
  readonly mixedTargetRotationUpperNrad: number;
}
interface Single extends Profile {
  readonly control: number;
  readonly target: number;
}
interface Dual extends Profile {
  readonly control: number;
  readonly targets: readonly [number, number];
}
export interface DualTargetCnotRequest {
  readonly contextId: string;
  readonly calibrationId: string;
  readonly evidenceOrigin: QuantumEvidenceOrigin;
  readonly qubits: number;
  readonly gates: ReadonlyArray<{
    readonly id: string;
    readonly control: number;
    readonly target: number;
  }>;
  readonly singles: readonly Single[];
  readonly duals: readonly Dual[];
  readonly maxConditionalLeakagePpb: number;
  readonly maxMixedTargetRotationNrad: number;
  readonly maxStates: number;
  readonly maxWork: number;
}
type Cost = { duration: bigint; leakage: bigint; rotation: bigint };
type Event = { indices: number[]; kind: 'cnot' | 'cnotnot'; profile: Single | Dual };
type State = { cost: Cost; previous: State | null; event: Event | null };
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => nonneg(x) && x > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
const key = (c: number, t: number) => c + ':' + t;
const pairKey = (c: number, a: number, b: number) =>
  c + ':' + Math.min(a, b) + ':' + Math.max(a, b);
const zero = (): Cost => ({ duration: 0n, leakage: 0n, rotation: 0n });
const add = (a: Cost, p: Profile): Cost => ({
  duration: a.duration + BigInt(p.durationTicks),
  leakage: a.leakage + BigInt(p.conditionalLeakageUpperPpb),
  rotation: a.rotation + BigInt(p.mixedTargetRotationUpperNrad),
});
const dom = (a: Cost, b: Cost) =>
  a.duration <= b.duration && a.leakage <= b.leakage && a.rotation <= b.rotation;
const out = (a: Cost) => ({
  durationTicks: a.duration.toString(),
  conditionalLeakageUpperPpb: a.leakage.toString(),
  mixedTargetRotationUpperNrad: a.rotation.toString(),
});
export function lowerDualTargetCnot(r: DualTargetCnotRequest) {
  const { qubits: n, gates, singles, duals } = r;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    typeof r.calibrationId !== 'string' ||
    !r.calibrationId.trim() ||
    !['measured', 'simulated', 'synthetic'].includes(r.evidenceOrigin) ||
    !pos(n) ||
    n > 256 ||
    !isArray(gates) ||
    gates.length > 4096 ||
    !isArray(singles) ||
    singles.length > 65536 ||
    !isArray(duals) ||
    duals.length > 65536 ||
    !nonneg(r.maxConditionalLeakagePpb) ||
    r.maxConditionalLeakagePpb > 1000000000 ||
    !nonneg(r.maxMixedTargetRotationNrad) ||
    !pos(r.maxStates) ||
    r.maxStates > 100000 ||
    !pos(r.maxWork) ||
    r.maxWork > 10000000
  )
    throw new RangeError('Invalid dual-target lowering bounds');
  const wire = (q: number) => nonneg(q) && q < n;
  const issue = (p: Profile) =>
    p.calibrationId !== r.calibrationId ||
    p.evidenceOrigin !== r.evidenceOrigin ||
    !pos(p.durationTicks) ||
    !nonneg(p.conditionalLeakageUpperPpb) ||
    p.conditionalLeakageUpperPpb > 1000000000 ||
    !nonneg(p.mixedTargetRotationUpperNrad);
  const s = new Map<string, Single>(),
    d = new Map<string, Dual>();
  for (const p of singles) {
    const raw: unknown = p;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      issue(p) ||
      !wire(p.control) ||
      !wire(p.target) ||
      p.control === p.target ||
      s.has(key(p.control, p.target))
    )
      throw new RangeError('Invalid/duplicate single calibration');
    s.set(key(p.control, p.target), { ...p });
  }
  for (const p of duals) {
    const raw: unknown = p;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      issue(p) ||
      !wire(p.control) ||
      !isArray(p.targets) ||
      Array.from(p.targets).length !== 2 ||
      !p.targets.every(wire) ||
      p.targets[0] === p.targets[1] ||
      p.targets.includes(p.control) ||
      d.has(pairKey(p.control, ...p.targets))
    )
      throw new RangeError('Invalid/duplicate dual calibration');
    d.set(pairKey(p.control, ...p.targets), { ...p, targets: [...p.targets] });
  }
  const ids = new Set<string>(),
    profiles: Single[] = [];
  let baseline = zero();
  for (const g of gates) {
    const raw: unknown = g;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof g.id !== 'string' ||
      !g.id.trim() ||
      ids.has(g.id) ||
      !wire(g.control) ||
      !wire(g.target) ||
      g.control === g.target
    )
      throw new RangeError('Invalid CNOT trace');
    ids.add(g.id);
    const p = s.get(key(g.control, g.target));
    if (p === undefined) throw new RangeError('Missing sequential calibration');
    profiles.push(p);
    baseline = add(baseline, p);
  }
  const admitted = (c: Cost) =>
    c.leakage <= BigInt(r.maxConditionalLeakagePpb) &&
    c.rotation <= BigInt(r.maxMixedTargetRotationNrad);
  const bank = Array.from({ length: gates.length + 1 }, () => [] as State[]);
  bank[0]!.push({ cost: zero(), previous: null, event: null });
  let work = 0,
    peak = 1;
  const charge = () => {
    if (work === r.maxWork) throw new RangeError('Dual lowering work cap exhausted');
    work++;
  };
  function offer(index: number, previous: State, event: Event) {
    charge();
    const cost = add(previous.cost, event.profile);
    if (!admitted(cost)) return;
    const list = bank[index]!;
    for (const x of list) {
      charge();
      if (dom(x.cost, cost)) return;
    }
    const kept = list.filter((x) => {
      charge();
      return !dom(cost, x.cost);
    });
    if (kept.length >= r.maxStates) throw new RangeError('Dual lowering state cap exhausted');
    kept.push({ cost, previous, event });
    bank[index] = kept;
    peak = Math.max(peak, kept.length);
  }
  for (let i = 0; i < gates.length; i++) {
    const first = gates[i]!,
      next = gates[i + 1];
    const native =
      first.control === next?.control && first.target !== next.target
        ? d.get(pairKey(first.control, first.target, next.target))
        : undefined;
    for (const a of bank[i]!) {
      offer(i + 1, a, { indices: [i], kind: 'cnot', profile: profiles[i]! });
      if (native !== undefined)
        offer(i + 2, a, { indices: [i, i + 1], kind: 'cnotnot', profile: native });
    }
    bank[i] = [];
  }
  let best: State | null = null;
  for (const a of bank[gates.length]!)
    if (
      best === null ||
      a.cost.duration < best.cost.duration ||
      (a.cost.duration === best.cost.duration &&
        (a.cost.leakage < best.cost.leakage ||
          (a.cost.leakage === best.cost.leakage && a.cost.rotation < best.cost.rotation)))
    )
      best = a;
  const path: Event[] = [];
  for (let t = best; t !== null && t.event !== null; t = t.previous) path.push(t.event);
  path.reverse();
  let at = 0,
    time = 0n;
  const events = path.map((e) => {
    for (const i of e.indices) if (i !== at++) throw new Error('Invalid lowering cover');
    const start = time;
    time += BigInt(e.profile.durationTicks);
    return {
      kind: e.kind,
      gateIds: e.indices.map((i) => gates[i]!.id),
      control: e.profile.control,
      targets:
        e.kind === 'cnot' ? [(e.profile as Single).target] : [...(e.profile as Dual).targets],
      startTick: start.toString(),
      endTick: time.toString(),
    };
  });
  if (best !== null && (at !== gates.length || time !== best.cost.duration))
    throw new Error('Invalid lowering replay');
  // Independently replay GF(2) rows. Simultaneous targets read the same control row.
  const rows = () => Array.from({ length: n }, (_, i) => 1n << BigInt(i));
  const original = rows(),
    lowered = rows();
  for (const g of gates) original[g.target] = original[g.target]! ^ original[g.control]!;
  for (const e of events) for (const t of e.targets) lowered[t] = lowered[t]! ^ lowered[e.control]!;
  if (best !== null && original.some((x, i) => x !== lowered[i]))
    throw new Error('Lowered CNOT transformation mismatch');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    status:
      best === null
        ? ('infeasible-declared-bounds' as const)
        : ('optimal-serial-adjacent-lowering' as const),
    sequential: out(baseline),
    sequentialBudgetAdmitted: admitted(baseline),
    selected: best === null ? null : out(best.cost),
    events,
    exactIdealLinearTransformation: best !== null,
    work,
    peakStates: peak,
    scope: 'declared-calibration-serial-cnot-trace' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
