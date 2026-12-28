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
  | { readonly rule: 'fuse'; readonly leftId: string; readonly rightId: string }
  | { readonly rule: 'commute'; readonly leftId: string; readonly rightId: string };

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
  return value === 'identity' || value === 'fuse' || value === 'commute';
}

export function normalizePhaseOperations(operations: readonly PhaseOperation[]): PhaseOperation[] {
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

function sameRotation(a: PhaseOperation, b: PhaseOperation): boolean {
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

/** Pairwise commutation of Pauli strings is the parity of unequal axes on shared qubits. */
function pauliCommutes(a: readonly PauliTerm[], b: readonly PauliTerm[]): boolean {
  const axes = new Map(a.map((term) => [term.qubit, term.axis]));
  let odd = false;
  for (const term of b) {
    const axis = axes.get(term.qubit);
    if (axis !== undefined && axis !== term.axis) odd = !odd;
  }
  return !odd;
}

/** The controlled generator is (P - Z_control P)/2. If every Pauli component of
 * two generators commutes, their exponentials commute exactly, not only up to phase.
 * This is deliberately sufficient rather than complete for special rotation angles.
 */
export function canCommuteNormalizedPhaseOperations(a: PhaseOperation, b: PhaseOperation): boolean {
  if (a.kind !== 'rotation' || b.kind !== 'rotation') return false;
  const components = (op: ExactPhaseRotation): ReadonlyArray<readonly PauliTerm[]> =>
    op.control === null
      ? [op.support]
      : [op.support, [...op.support, { qubit: op.control, axis: 'Z' }]];
  return components(a).every((left) => components(b).every((right) => pauliCommutes(left, right)));
}

export interface CommutingPhaseRewrite extends PhaseRewrite {
  readonly commutationChecks: number;
  readonly commutationBudgetExhausted: boolean;
}

/** Move a rotation left across proven commuting neighbors only when doing so
 * exposes a fusion. Every move is independently replayable; opaque operators
 * are hard barriers, and an exhausted discovery budget cannot authorize a move.
 */
export function fuseCommutingPauliPhases(
  input: readonly PhaseOperation[],
  maxCommutationChecks: number,
): CommutingPhaseRewrite {
  if (
    !Number.isSafeInteger(maxCommutationChecks) ||
    maxCommutationChecks < 0 ||
    maxCommutationChecks > 1_000_000
  )
    throw new RangeError('Invalid commutation check budget');
  const stack: PhaseOperation[] = [];
  const steps: PhaseRewriteStep[] = [];
  let checked = 0;
  let exhausted = false;
  for (const op of normalizePhaseOperations(input)) {
    if (op.kind === 'rotation' && op.quarterTurns === 0) {
      steps.push({ rule: 'identity', gateId: op.id });
      continue;
    }
    let match = -1;
    if (op.kind === 'rotation') {
      for (let i = stack.length - 1; i >= 0; i--) {
        const previous = stack[i]!;
        if (sameRotation(previous, op)) {
          match = i;
          break;
        }
        if (previous.kind === 'opaque') break;
        if (checked === maxCommutationChecks) {
          exhausted = true;
          break;
        }
        checked++;
        if (!canCommuteNormalizedPhaseOperations(previous, op)) break;
      }
    }
    if (match < 0 || op.kind !== 'rotation') {
      stack.push(op);
      continue;
    }
    const previous = stack[match]!;
    if (previous.kind !== 'rotation') throw new Error('Commuting fusion match invariant violated');
    for (let j = stack.length - 1; j > match; j--)
      steps.push({ rule: 'commute', leftId: stack[j]!.id, rightId: op.id });
    steps.push({ rule: 'fuse', leftId: previous.id, rightId: op.id });
    const result = turns(previous.quarterTurns + op.quarterTurns);
    if (result === 0) stack.splice(match, 1);
    else stack[match] = { ...previous, quarterTurns: result };
  }
  return {
    operations: stack,
    steps,
    commutationChecks: checked,
    commutationBudgetExhausted: exhausted,
  };
}

/** Stream adjacent equivalent-generator fusions. A zero modulo-16 phase is
 * exact identity at every control condition; phase 8 must not be discarded. */
export function fuseExactPauliPhases(input: readonly PhaseOperation[]): PhaseRewrite {
  const stack: PhaseOperation[] = [];
  const steps: PhaseRewriteStep[] = [];
  for (const op of normalizePhaseOperations(input)) {
    if (op.kind === 'rotation' && op.quarterTurns === 0) {
      steps.push({ rule: 'identity', gateId: op.id });
      continue;
    }
    const left = stack[stack.length - 1];
    if (left?.kind === 'rotation' && op.kind === 'rotation' && sameRotation(left, op)) {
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

/** Independently replay the exact local identity, fusion and commutation rules on a linked list.
 * Linear in step count and support sizes; no global circuit simulation.
 * The expected output includes both operation IDs and opaque digests. */
export function verifyPhaseRewrite(
  input: readonly PhaseOperation[],
  rewrite: PhaseRewrite,
): { readonly valid: boolean; readonly reason: string } {
  const initial = normalizePhaseOperations(input);
  const expected = normalizePhaseOperations(rewrite.operations);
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
    } else if (step.rule === 'commute') {
      const left = nodes.get(step.leftId);
      const right = nodes.get(step.rightId);
      if (
        !left ||
        !right ||
        left.next !== step.rightId ||
        right.prev !== step.leftId ||
        !canCommuteNormalizedPhaseOperations(left.op, right.op)
      ) {
        return { valid: false, reason: 'commutation-rule-mismatch' };
      }
      const before = left.prev;
      const after = right.next;
      if (before === null) head = step.rightId;
      else nodes.get(before)!.next = step.rightId;
      if (after !== null) nodes.get(after)!.prev = step.leftId;
      right.prev = before;
      right.next = step.leftId;
      left.prev = step.rightId;
      left.next = after;
    } else {
      const left = nodes.get(step.leftId);
      const right = nodes.get(step.rightId);
      if (
        !left ||
        !right ||
        left.next !== step.rightId ||
        left.op.kind !== 'rotation' ||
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
