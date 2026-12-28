/**
 * Exact local Pauli rotation fusion with replayable axioms. Quarter-turn
 * integer k denotes exp(-i k π P/8), with an optional single control.
 * Period is 16, not 8: a 2π rotation is -I and a controlled -I is relative
 * phase. This is a narrow circuit-preserving rule set, not a ZX compiler.
 */
export interface PauliTerm {
  readonly qubit: number;
  readonly axis: 'X' | 'Y' | 'Z';
}

export interface ExactPhaseRotation {
  readonly kind: 'rotation';
  readonly id: string;
  readonly support: readonly PauliTerm[];
  readonly control: number | null;
  readonly quarterTurns: number;
}

export interface OpaquePhaseOperation {
  readonly kind: 'opaque';
  readonly id: string;
  readonly instructionDigest: string;
}

export type PhaseOperation = ExactPhaseRotation | OpaquePhaseOperation;
export type PhaseRewriteStep =
  | { readonly rule: 'identity'; readonly gateId: string }
  | { readonly rule: 'fuse'; readonly leftId: string; readonly rightId: string };

export interface PhaseRewrite {
  readonly operations: readonly PhaseOperation[];
  readonly steps: readonly PhaseRewriteStep[];
}

function text(value: unknown): void {
  if (typeof value !== 'string' || value.trim().length === 0)
    throw new Error('nonempty operation identity required');
}

function qubit(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('invalid qubit index');
}

function axis(value: unknown): void {
  if (value !== 'X' && value !== 'Y' && value !== 'Z') throw new Error('unsupported Pauli axis');
}

function turns(k: number): number {
  if (!Number.isSafeInteger(k)) throw new RangeError('quarter turns must be safe integers');
  return ((k % 16) + 16) % 16;
}

function validOperationKind(value: unknown): boolean {
  return value === 'rotation' || value === 'opaque';
}

function validRule(value: unknown): boolean {
  return value === 'identity' || value === 'fuse';
}

function normalize(operations: readonly PhaseOperation[]): PhaseOperation[] {
  const ids = new Set<string>();
  return operations.map((op) => {
    if (!validOperationKind(op.kind)) throw new Error('unsupported phase operation kind');
    text(op.id);
    if (ids.has(op.id)) throw new Error('duplicate operation ID');
    ids.add(op.id);
    if (op.kind === 'opaque') {
      text(op.instructionDigest);
      return { ...op };
    }
    if (op.support.length === 0) throw new Error('empty Pauli support');
    const support = [...op.support].sort((a, b) => a.qubit - b.qubit);
    const qubits = new Set<number>();
    for (const term of support) {
      qubit(term.qubit);
      axis(term.axis);
      if (qubits.has(term.qubit)) throw new Error('duplicate Pauli support qubit');
      qubits.add(term.qubit);
    }
    if (op.control !== null) {
      qubit(op.control);
      if (qubits.has(op.control)) throw new Error('control overlaps Pauli support');
    }
    return {
      ...op,
      support: support.map((term) => ({ ...term })),
      quarterTurns: turns(op.quarterTurns),
    };
  });
}

function sameRotation(a: PhaseOperation, b: PhaseOperation): a is ExactPhaseRotation {
  return (
    a.kind === 'rotation' &&
    b.kind === 'rotation' &&
    a.control === b.control &&
    a.support.length === b.support.length &&
    a.support.every(
      (term, i) => term.qubit === b.support[i]!.qubit && term.axis === b.support[i]!.axis,
    )
  );
}

function sameOperation(a: PhaseOperation, b: PhaseOperation): boolean {
  if (a.id !== b.id || a.kind !== b.kind) return false;
  if (a.kind === 'opaque' && b.kind === 'opaque')
    return a.instructionDigest === b.instructionDigest;
  return (
    a.kind === 'rotation' &&
    b.kind === 'rotation' &&
    sameRotation(a, b) &&
    a.quarterTurns === b.quarterTurns
  );
}

/** Stream adjacent equivalent-generator fusions. A zero modulo-16 phase is
 * exact identity at every control condition; phase 8 must not be discarded. */
export function fuseExactPauliPhases(input: readonly PhaseOperation[]): PhaseRewrite {
  const stack: PhaseOperation[] = [];
  const steps: PhaseRewriteStep[] = [];
  for (const op of normalize(input)) {
    if (op.kind === 'rotation' && op.quarterTurns === 0) {
      steps.push({ rule: 'identity', gateId: op.id });
      continue;
    }
    const left = stack[stack.length - 1];
    if (left !== undefined && op.kind === 'rotation' && sameRotation(left, op)) {
      steps.push({ rule: 'fuse', leftId: left.id, rightId: op.id });
      const result = turns(left.quarterTurns + op.quarterTurns);
      stack.pop();
      if (result !== 0) stack.push({ ...left, quarterTurns: result });
    } else {
      stack.push(op);
    }
  }
  return { operations: stack, steps };
}

interface Node {
  op: PhaseOperation;
  prev: string | null;
  next: string | null;
}

/** Independently replay only the two exact local rules on a linked list.
 * Linear in step count and support sizes; no global circuit simulation.
 * The expected output includes both operation IDs and opaque digests. */
export function verifyPhaseRewrite(
  input: readonly PhaseOperation[],
  rewrite: PhaseRewrite,
): { readonly valid: boolean; readonly reason: string } {
  const initial = normalize(input);
  const expected = normalize(rewrite.operations);
  const nodes = new Map<string, Node>();
  let head = initial[0]?.id ?? null;
  for (const [i, op] of initial.entries()) {
    nodes.set(op.id, { op, prev: initial[i - 1]?.id ?? null, next: initial[i + 1]?.id ?? null });
  }
  function unlink(id: string): void {
    const node = nodes.get(id)!;
    if (node.prev === null) head = node.next;
    else nodes.get(node.prev)!.next = node.next;
    if (node.next !== null) nodes.get(node.next)!.prev = node.prev;
    nodes.delete(id);
  }
  for (const step of rewrite.steps) {
    if (!validRule(step.rule)) return { valid: false, reason: 'unsupported-rule' };
    if (step.rule === 'identity') {
      const node = nodes.get(step.gateId);
      if (node?.op.kind !== 'rotation' || node.op.quarterTurns !== 0) {
        return { valid: false, reason: 'identity-rule-mismatch' };
      }
      unlink(step.gateId);
    } else {
      const left = nodes.get(step.leftId);
      const right = nodes.get(step.rightId);
      if (
        !left ||
        !right ||
        left.next !== step.rightId ||
        right.op.kind !== 'rotation' ||
        !sameRotation(left.op, right.op)
      ) {
        return { valid: false, reason: 'fusion-rule-mismatch' };
      }
      const result = turns(left.op.quarterTurns + right.op.quarterTurns);
      unlink(step.rightId);
      if (result === 0) unlink(step.leftId);
      else left.op = { ...left.op, quarterTurns: result };
    }
  }
  let i = 0;
  for (let id = head; id !== null;) {
    const node = nodes.get(id)!;
    const wanted = expected[i++];
    if (!wanted || !sameOperation(node.op, wanted))
      return { valid: false, reason: 'output-mismatch' };
    id = node.next;
  }
  return i === expected.length
    ? { valid: true, reason: 'exact-local-rules' }
    : { valid: false, reason: 'output-mismatch' };
}
