import {
  selectEquivalentCliffordTCircuit,
  type CliffordTEquivalentSelectionRequest,
} from './clifford-t-equivalent-selection.js';
import type { ExactCliffordTCompositeRequest } from './exact-clifford-t-composite.js';
type Operation = ExactCliffordTCompositeRequest['operations'][number];
export interface VerifiedCliffordTRewriteRequest extends Omit<
  CliffordTEquivalentSelectionRequest,
  'candidates'
> {
  readonly maxRewrites: number;
}
/** Deterministic strictly length-decreasing local symbolic rewrites;
 * accepted ONLY after the entire original and replacement composite are
 * independently algebraically verified projectively equivalent. */
export function rewriteVerifiedCliffordTCircuit(r: VerifiedCliffordTRewriteRequest) {
  if (
    !Number.isSafeInteger(r.maxRewrites) ||
    r.maxRewrites < 1 ||
    r.maxRewrites > 64 ||
    r.reference.length > 64
  )
    throw new RangeError('Invalid bounded symbolic rewrite allowance');
  type Entry = { op: Operation; sources: string[] };
  const entries: Entry[] = [],
    seen = new Set(r.reference.map((op) => op.id));
  const history: Array<{
    rule: string;
    sourceOperationIds: string[];
    replacementId: string | null;
  }> = [];
  let serial = 0;
  const same = (a: Operation, b: Operation) =>
    a.qubits.length === b.qubits.length && a.qubits.every((x, i) => x === b.qubits[i]);
  const newId = () => {
    let v;
    do {
      v = 'verified-rewrite:' + serial++;
    } while (seen.has(v));
    seen.add(v);
    return v;
  };
  function replace(count: number, rule: string, gate: Operation['gate'] | null) {
    const removed = entries.splice(entries.length - count, count),
      sourceOperationIds = removed.flatMap((e) => e.sources);
    const replacementId = gate === null ? null : newId();
    if (gate !== null && replacementId !== null)
      entries.push({
        op: { id: replacementId, gate, qubits: [...removed[0]!.op.qubits] },
        sources: sourceOperationIds,
      });
    history.push({ rule, sourceOperationIds, replacementId });
  }
  function reduce() {
    if (history.length >= r.maxRewrites) return false;
    const b = entries.at(-1)?.op,
      a = entries.at(-2)?.op,
      z = entries.at(-3)?.op;
    if (!a || !b) return false;
    if (same(a, b)) {
      if (
        (a.gate === b.gate && ['h', 'x', 'y', 'z', 'cx', 'cz', 'ccz'].includes(a.gate)) ||
        (a.gate === 's' && b.gate === 'sdg') ||
        (a.gate === 'sdg' && b.gate === 's') ||
        (a.gate === 't' && b.gate === 'tdg') ||
        (a.gate === 'tdg' && b.gate === 't')
      ) {
        replace(2, 'inverse-pair', null);
        return true;
      }
      if (a.gate === b.gate && a.gate === 't') {
        replace(2, 'T-pair-to-S', 's');
        return true;
      }
      if (a.gate === b.gate && a.gate === 'tdg') {
        replace(2, 'Tdagger-pair-to-Sdagger', 'sdg');
        return true;
      }
      if (a.gate === b.gate && (a.gate === 's' || a.gate === 'sdg')) {
        replace(2, 'phase-pair-to-Z', 'z');
        return true;
      }
    }
    if (z && same(z, a) && same(a, b) && z.gate === b.gate && a.qubits.length === 1) {
      if (['t', 'tdg', 's', 'sdg'].includes(z.gate) && (a.gate === 'x' || a.gate === 'y')) {
        replace(3, 'phase-sandwich-Pauli-projective', a.gate);
        return true;
      }
      if (z.gate === 'h' && (a.gate === 'x' || a.gate === 'z' || a.gate === 'y')) {
        replace(3, 'Hadamard-sandwich-Pauli', a.gate === 'x' ? 'z' : a.gate === 'z' ? 'x' : 'y');
        return true;
      }
    }
    return false;
  }
  for (const op of r.reference) {
    entries.push({ op: { ...op, qubits: [...op.qubits] }, sources: [op.id] });
    while (reduce()) {
      /* bounded decreasing stack */
    }
  }
  const candidate = entries.map((e) => e.op);
  const verification = selectEquivalentCliffordTCircuit({
    ...r,
    candidates: [{ id: 'rewritten', operations: candidate }],
  });
  const accepted =
    verification.status === 'minimum-symbolic-cost-in-declared-equivalent-family' &&
    verification.selected.id === 'rewritten';
  const equivalent = verification.candidates.at(0)?.equivalent === true;
  const common = {
    verification,
    history,
    rewriteBudgetReached: history.length === r.maxRewrites,
    scope: 'verified-local-symbolic-rewrites-not-global-circuit-optimality-or-hardware' as const,
  };
  if (!equivalent)
    return {
      ...common,
      status: 'rewrite-not-certified' as const,
      operations: r.reference,
      sourceMap: r.reference.map((op) => ({ operationId: op.id, sourceOperationIds: [op.id] })),
    };
  if (!accepted)
    return {
      ...common,
      status: 'no-verified-cost-improvement' as const,
      operations: r.reference,
      sourceMap: r.reference.map((op) => ({ operationId: op.id, sourceOperationIds: [op.id] })),
    };
  return {
    ...common,
    status: 'verified-cost-reducing-rewrite' as const,
    operations: candidate,
    sourceMap: entries.map((e) => ({ operationId: e.op.id, sourceOperationIds: e.sources })),
  };
}
