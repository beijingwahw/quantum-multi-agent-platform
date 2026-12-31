import { createHash } from 'node:crypto';
export type QsmGateKind =
  | 'h'
  | 'x'
  | 'y'
  | 'z'
  | 's'
  | 'sdg'
  | 't'
  | 'tdg'
  | 'rx'
  | 'ry'
  | 'rz'
  | 'cx'
  | 'cz'
  | 'cp'
  | 'crz'
  | 'swap'
  | 'measure'
  | 'opaque';
export type QsmAccessMode = 'read-like' | 'write-like';
export interface FiniteQsmAccessOperation {
  readonly id: string;
  readonly gate: QsmGateKind;
  readonly operands: readonly string[];
  readonly durationTicks: number;
  readonly resultSlot?: string;
  readonly dependsOn?: readonly string[];
}
export interface FiniteQsmAccessDagRequest {
  readonly objectIds: readonly string[];
  readonly operations: readonly FiniteQsmAccessOperation[];
  readonly maximumWork: number;
}
const read = 'read-like' as const,
  write = 'write-like' as const;
function modes(g: QsmGateKind, n: number): QsmAccessMode[] {
  if (g === 'opaque') {
    if (n < 1) throw new RangeError('Opaque gate must name operands');
    return Array<QsmAccessMode>(n).fill(write);
  }
  const singleRead = ['z', 's', 'sdg', 't', 'tdg', 'rz'],
    singleWrite = ['h', 'x', 'y', 'rx', 'ry', 'measure'],
    doubleRead = ['cz', 'cp', 'crz'];
  if (singleRead.includes(g) && n === 1) return [read];
  if (singleWrite.includes(g) && n === 1) return [write];
  if (doubleRead.includes(g) && n === 2) return [read, read];
  if (g === 'cx' && n === 2) return [read, write];
  if (g === 'swap' && n === 2) return [write, write];
  throw new RangeError('Unknown QSM gate or original operand arity mismatch');
}
const id = (v: string) => typeof v === 'string' && v.trim().length > 0;
/** Finite original sequential program access dependency certificate.
 * Conservative opaque access and parametric mixing gates are exclusive.
 * A read-like access describes computational-basis block diagonality,
 * never copying a quantum state or ordinary classical read semantics. */
export function compileFiniteQsmAccessDag(input: FiniteQsmAccessDagRequest) {
  const r = structuredClone(input),
    scope =
      'finite-declared-QSM-read-write-access-conflict-DAG-and-unconstrained-tick-lower-bound' as const;
  if (
    !Number.isSafeInteger(r.maximumWork) ||
    r.maximumWork < 1 ||
    r.maximumWork > 100000000 ||
    r.objectIds.length > 10000 ||
    r.operations.length > 2000 ||
    r.objectIds.some((x) => !id(x)) ||
    new Set(r.objectIds).size !== r.objectIds.length
  )
    throw new RangeError('Invalid finite original QSM access population or work cap');
  const n = r.operations.length,
    totalAccess = r.operations.reduce(
      (s, x) => s + x.operands.length + (x.dependsOn?.length ?? 0) + 1,
      0,
    ),
    work = BigInt(n) * BigInt(n + totalAccess + 1);
  if (work > BigInt(r.maximumWork))
    return {
      status: 'QSM-access-DAG-declared-work-withheld' as const,
      scope,
      certificate: null,
    };
  const objects = new Set(r.objectIds),
    indices = new Map<string, number>(),
    lastWrite = new Map<string, number>(),
    readers = new Map<string, number[]>(),
    slots = new Map<string, number>(),
    finish: number[] = [],
    rows = [];
  for (const [index, op] of r.operations.entries()) {
    if (
      !id(op.id) ||
      indices.has(op.id) ||
      op.operands.some((v) => !objects.has(v)) ||
      new Set(op.operands).size !== op.operands.length ||
      !Number.isSafeInteger(op.durationTicks) ||
      op.durationTicks < 1 ||
      (op.dependsOn && new Set(op.dependsOn).size !== op.dependsOn.length) ||
      (op.gate === 'measure' && op.resultSlot === undefined) ||
      (op.resultSlot !== undefined && (op.gate !== 'measure' || !id(op.resultSlot)))
    )
      throw new RangeError('Invalid original QSM operation, measurement slot or operands');
    const access = modes(op.gate, op.operands.length),
      pred = new Set<number>();
    for (const dependency of op.dependsOn ?? []) {
      const p = indices.get(dependency);
      if (p === undefined)
        throw new RangeError('QSM explicit dependency must name an earlier operation');
      pred.add(p);
    }
    for (const [i, objectId] of op.operands.entries()) {
      const w = lastWrite.get(objectId);
      if (w !== undefined) pred.add(w);
      if (access[i] === read) {
        const old = readers.get(objectId) ?? [];
        old.push(index);
        readers.set(objectId, old);
      } else {
        for (const p of readers.get(objectId) ?? []) pred.add(p);
        readers.delete(objectId);
        lastWrite.set(objectId, index);
      }
    }
    if (op.resultSlot !== undefined) {
      const old = slots.get(op.resultSlot);
      if (old !== undefined) pred.add(old);
      slots.set(op.resultSlot, index);
    }
    const predecessors = [...pred].sort((a, b) => a - b),
      earliestStartTick = predecessors.reduce((m, p) => Math.max(m, finish[p]!), 0),
      earliestFinishTick = earliestStartTick + op.durationTicks;
    if (!Number.isSafeInteger(earliestFinishTick))
      throw new RangeError('QSM declared unconstrained logical ticks exceed exact integer bound');
    finish.push(earliestFinishTick);
    indices.set(op.id, index);
    rows.push({
      id: op.id,
      accesses: op.operands.map((objectId, i) => ({
        objectId,
        mode: access[i]!,
      })),
      predecessorIds: predecessors.map((p) => r.operations[p]!.id),
      earliestStartTick,
      earliestFinishTick,
    });
  }
  const certificate = {
    rows,
    requiredWork: String(work),
    unconstrainedLogicalMakespanTicks: finish.reduce((m, v) => Math.max(m, v), 0),
    opaqueGateAccessConservative: true as const,
    communicationOrHardwareCapacityIncluded: false as const,
    quantumStateCloned: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-QSM-access-DAG' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
