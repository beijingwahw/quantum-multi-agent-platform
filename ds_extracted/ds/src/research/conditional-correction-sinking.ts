import { createHash } from 'node:crypto';
export type QSinkGateKind = 'h' | 's' | 'sdg' | 't' | 'tdg' | 'x' | 'y' | 'z' | 'cx' | 'cz';
export type QSinkOperation =
  | {
      readonly id: string;
      readonly kind: QSinkGateKind;
      readonly qubits: readonly number[];
      readonly cycles: number;
    }
  | {
      readonly id: string;
      readonly kind: 'conditional-s';
      readonly qubits: readonly [number];
      readonly cycles: number;
      readonly sign: 1 | -1;
      readonly conditionId: string;
    }
  | {
      readonly id: string;
      readonly kind: 'measure-z-discard';
      readonly qubits: readonly [number];
      readonly cycles: number;
    };
type ResolvedOperation =
  | QSinkOperation
  | {
      readonly id: string;
      readonly kind: 'conditional-h' | 'conditional-frame-x' | 'conditional-frame-z';
      readonly qubits: readonly [number];
      readonly cycles: number;
      readonly conditionId: string;
    };
export type QSinkEvidence =
  | { readonly id: string; readonly kind: 'external-ready-cycle'; readonly readyCycle: number }
  | {
      readonly id: string;
      readonly kind: 'decoded-after-measurement';
      readonly producerId: string;
      readonly latencyCycles: number;
    };
export interface QSinkRequest {
  readonly qubits: number;
  readonly operations: readonly QSinkOperation[];
  readonly evidence: readonly QSinkEvidence[];
  readonly conditionalHCycles: number;
  readonly frameUpdateCycles: number;
  readonly maxRewriteAttempts: number;
}
const int = (v: number, l: number, h: number) => Number.isSafeInteger(v) && v >= l && v <= h;
const txt = (s: string) => typeof s === 'string' && s.trim().length > 0 && s.length <= 256;
const arr = (v: unknown): boolean => Array.isArray(v);
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const unitary = new Set<string>(['h', 's', 'sdg', 't', 'tdg', 'x', 'y', 'z', 'cx', 'cz']);
const conditional = (
  g: ResolvedOperation,
): g is Extract<ResolvedOperation, { conditionId: string }> => 'conditionId' in g;
const safeAdd = (a: number, b: number) => {
  const v = a + b;
  if (!Number.isSafeInteger(v)) throw new RangeError('Decoder schedule cycle overflow');
  return v;
};
type Rewrite = {
  correctionId: string;
  rule: string;
  crossedIds: string[];
  replacementIds: string[];
};
/** arXiv:2611.36028v1 Section III conditional-correction sinking. This is
 * a declared logical operation / classical decoder-result scheduler, not
 * a physical gadget simulator. S crosses only proven commuting operations,
 * flips sign across X/Y, or becomes H followed by a conditional Pauli-frame
 * update across H→S/Sdg. A Z measurement erases S only when the measured
 * wire is explicitly discarded. Fixed-classical branches may differ by a
 * global phase; coherent conditional control is not represented.
 */
export function compileConditionalCorrectionSinking(r: QSinkRequest) {
  if (
    !int(r.qubits, 1, 4096) ||
    !arr(r.operations) ||
    r.operations.length > 4096 ||
    !arr(r.evidence) ||
    r.evidence.length > 4096 ||
    !int(r.conditionalHCycles, 1, 1_000_000_000) ||
    !int(r.frameUpdateCycles, 0, 1_000_000_000) ||
    !int(r.maxRewriteAttempts, 1, 20000)
  )
    throw new RangeError('Invalid bounded correction-sinking request');
  const ids = new Set<string>(),
    evidence = new Map<string, QSinkEvidence>(),
    byId = new Map<string, QSinkOperation>(),
    consumed = new Set<number>();
  for (const e of r.evidence) {
    const kind: unknown = e.kind;
    if (
      !txt(e.id) ||
      evidence.has(e.id) ||
      (kind !== 'external-ready-cycle' && kind !== 'decoded-after-measurement')
    )
      throw new RangeError('Invalid duplicate decoder evidence identity');
    if (
      e.kind === 'external-ready-cycle'
        ? !int(e.readyCycle, 0, Number.MAX_SAFE_INTEGER)
        : !txt(e.producerId) || !int(e.latencyCycles, 0, 1_000_000_000)
    )
      throw new RangeError('Invalid decoder readiness');
    evidence.set(e.id, e);
  }
  for (const o of r.operations) {
    if (
      !txt(o.id) ||
      ids.has(o.id) ||
      !int(o.cycles, 1, 1_000_000_000) ||
      !arr(o.qubits) ||
      o.qubits.length !== (o.kind === 'cx' || o.kind === 'cz' ? 2 : 1) ||
      o.qubits.some((q) => !int(q, 0, r.qubits - 1) || consumed.has(q)) ||
      new Set(o.qubits).size !== o.qubits.length
    )
      throw new RangeError('Invalid operation, duration, or consumed qubit reference');
    if (o.kind === 'conditional-s') {
      const sign: unknown = o.sign;
      if (sign !== 1 && sign !== -1) throw new RangeError('Invalid conditional S exponent');
      const e = evidence.get(o.conditionId);
      if (
        !e ||
        (e.kind === 'decoded-after-measurement' &&
          byId.get(e.producerId)?.kind !== 'measure-z-discard')
      )
        throw new RangeError('Conditional correction lacks causal decoder producer');
    } else if (o.kind === 'measure-z-discard') consumed.add(o.qubits[0]);
    else if (!unitary.has(o.kind)) throw new RangeError('Unknown logical operation');
    ids.add(o.id);
    byId.set(o.id, o);
  }
  for (const e of evidence.values())
    if (
      e.kind === 'decoded-after-measurement' &&
      byId.get(e.producerId)?.kind !== 'measure-z-discard'
    )
      throw new RangeError('Decoder evidence names a missing measurement');
  function schedule(ops: readonly ResolvedOperation[]) {
    const last = new Array<number>(r.qubits).fill(0),
      ready = new Map<string, number>(),
      producers = new Map<string, string[]>();
    for (const e of evidence.values())
      if (e.kind === 'external-ready-cycle') ready.set(e.id, e.readyCycle);
      else {
        const a = producers.get(e.producerId) ?? [];
        a.push(e.id);
        producers.set(e.producerId, a);
      }
    const times = [];
    let makespan = 0,
      idle = 0;
    for (const g of ops) {
      const qubitReady = Math.max(...g.qubits.map((q) => last[q]!));
      let start = qubitReady,
        decoderWait = 0;
      if (conditional(g)) {
        const t = ready.get(g.conditionId);
        if (t === undefined)
          throw new Error('Rewritten schedule violates causal decoder dependency');
        if (t > start) {
          decoderWait = t - start;
          start = t;
          idle = safeAdd(idle, decoderWait);
        }
      }
      const end = safeAdd(start, g.cycles);
      makespan = Math.max(makespan, end);
      for (const q of g.qubits) last[q] = end;
      for (const id of producers.get(g.id) ?? []) {
        const e = evidence.get(id)!;
        if (e.kind !== 'decoded-after-measurement') throw new Error('Unexpected decoder producer');
        ready.set(id, safeAdd(end, e.latencyCycles));
      }
      times.push({
        operationId: g.id,
        startCycle: start,
        endCycle: end,
        decoderWaitCycles: decoderWait,
      });
    }
    return { makespanCycles: makespan, totalLocalDecoderWaitCycles: idle, times };
  }
  const original = r.operations.map((g) => ({
    ...g,
    qubits: [...g.qubits],
  })) as ResolvedOperation[];
  let ops = original,
    attempts = 0;
  const baseline = schedule(original),
    accepted: Rewrite[] = [];
  let currentSchedule = baseline;
  const better = (a: ReturnType<typeof schedule>, b: ReturnType<typeof schedule>) =>
    a.makespanCycles < b.makespanCycles ||
    (a.makespanCycles === b.makespanCycles &&
      a.totalLocalDecoderWaitCycles < b.totalLocalDecoderWaitCycles);
  const generated = new Set(ids);
  function uniqueId(id: string, suffix: string) {
    let candidate = JSON.stringify([id, suffix]);
    while (generated.has(candidate)) candidate += '!';
    generated.add(candidate);
    return candidate;
  }
  for (const source of original) {
    if (source.kind !== 'conditional-s' || attempts >= r.maxRewriteAttempts) continue;
    const steps: Rewrite[] = [];
    let candidate = [...ops],
      bestOps = ops,
      bestSchedule = currentSchedule,
      bestSteps: Rewrite[] = [];
    while (attempts < r.maxRewriteAttempts) {
      const index = candidate.findIndex((g) => g.id === source.id);
      if (index < 0) break;
      const corr = candidate[index]!;
      if (corr.kind !== 'conditional-s') break;
      const q = corr.qubits[0];
      const nextIndex = candidate.findIndex((g, i) => i > index && g.qubits.includes(q));
      if (nextIndex < 0) break;
      const next = candidate[nextIndex]!;
      let rule: string,
        following = nextIndex,
        replacement: ResolvedOperation[] = [corr];
      const crossed = [next.id];
      if (next.kind === 'measure-z-discard') {
        rule = 'discarded-z-measurement';
        replacement = [];
      } else if (
        next.kind === 's' ||
        next.kind === 'sdg' ||
        next.kind === 'z' ||
        next.kind === 't' ||
        next.kind === 'tdg' ||
        next.kind === 'cz' ||
        (next.kind === 'cx' && next.qubits[0] === q)
      ) {
        rule = 'commuting-diagonal-or-control';
      } else if (next.kind === 'x' || next.kind === 'y') {
        rule = 'pauli-conjugation-flips-s-sign';
        replacement = [{ ...corr, sign: corr.sign === 1 ? -1 : 1 }];
      } else if (next.kind === 'h') {
        following = candidate.findIndex((g, i) => i > nextIndex && g.qubits.includes(q));
        if (following < 0) break;
        const s = candidate[following]!;
        if (s.kind !== 's' && s.kind !== 'sdg') break;
        crossed.push(s.id);
        rule = 'h-then-s-conditional-h-and-frame';
        const sign = s.kind === 's' ? 1 : -1,
          frame = corr.sign === sign ? 'conditional-frame-x' : 'conditional-frame-z';
        replacement = [
          {
            id: uniqueId(corr.id, 'H'),
            kind: 'conditional-h',
            qubits: [q],
            cycles: r.conditionalHCycles,
            conditionId: corr.conditionId,
          },
          {
            id: uniqueId(corr.id, 'frame'),
            kind: frame,
            qubits: [q],
            cycles: r.frameUpdateCycles,
            conditionId: corr.conditionId,
          },
        ];
      } else break;
      attempts++;
      // Only the conditional correction moves across intervening disjoint ops;
      // all original deterministic operations retain their relative list order.
      candidate = [
        ...candidate.slice(0, index),
        ...candidate.slice(index + 1, following + 1),
        ...replacement,
        ...candidate.slice(following + 1),
      ];
      steps.push({
        correctionId: corr.id,
        rule,
        crossedIds: crossed,
        replacementIds: replacement.map((g) => g.id),
      });
      const s = schedule(candidate);
      if (better(s, bestSchedule)) {
        bestSchedule = s;
        bestOps = candidate;
        bestSteps = [...steps];
      }
      if (replacement.length !== 1 || replacement[0]!.kind !== 'conditional-s') break;
    }
    ops = bestOps;
    currentSchedule = bestSchedule;
    accepted.push(...bestSteps);
  }
  return {
    programDigest: sha({ qubits: r.qubits, operations: r.operations, evidence: r.evidence }),
    rewrittenDigest: sha({ qubits: r.qubits, operations: ops, evidence: r.evidence }),
    baseline,
    currentSchedule,
    rewrittenOperations: ops,
    rewrites: accepted,
    rewriteAttempts: attempts,
    budgetReached: attempts === r.maxRewriteAttempts,
    savedMakespanCycles: baseline.makespanCycles - currentSchedule.makespanCycles,
    savedLocalDecoderWaitCycles:
      baseline.totalLocalDecoderWaitCycles - currentSchedule.totalLocalDecoderWaitCycles,
    scope:
      'declared-logical-reserved-slot-schedule-classical-branch-equivalence-not-hardware-speedup' as const,
  };
}
