import { createHash } from 'node:crypto';
import type {
  FiniteQsmAccessDagRequest,
  QsmAccessMode,
  QsmGateKind,
  compileFiniteQsmAccessDag,
} from './finite-qsm-access-dag.js';
export type FiniteQsmAccessDagReport = ReturnType<typeof compileFiniteQsmAccessDag>;
const write = 'write-like' as const,
  read = 'read-like' as const;
/** Review original gates without invoking the producer. Reconstruct compressed
 * predecessors by scanning backward, and earliest times by all pairwise
 * conflicts, not the producer's incremental last-writer ledger. */
export function verifyFiniteQsmAccessDag(
  input: FiniteQsmAccessDagRequest,
  claimed: FiniteQsmAccessDagReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const validId = (v: string) => typeof v === 'string' && v.trim().length > 0,
      safe = (v: number, min: number, max = Number.MAX_SAFE_INTEGER) =>
        Number.isSafeInteger(v) && v >= min && v <= max,
      n = r.operations.length;
    if (
      !safe(r.maximumWork, 1, 100000000) ||
      n > 2000 ||
      r.objectIds.length > 10000 ||
      r.objectIds.some((v) => !validId(v)) ||
      new Set(r.objectIds).size !== r.objectIds.length
    )
      return mismatch('Original QSM population or work cap invalid');
    const totalAccess = r.operations.reduce(
        (s, x) => s + x.operands.length + (x.dependsOn?.length ?? 0) + 1,
        0,
      ),
      work = BigInt(n) * BigInt(n + totalAccess + 1);
    if (work > BigInt(r.maximumWork)) return mismatch('Original QSM declared work cap exceeded');
    // Tables independently classify computational-basis transitions: a
    // non-diagonal supported axis or CNOT target may change the value.
    const catalogue: Partial<Record<QsmGateKind, readonly QsmAccessMode[]>> = {
      h: [write],
      x: [write],
      y: [write],
      z: [read],
      s: [read],
      sdg: [read],
      t: [read],
      tdg: [read],
      rx: [write],
      ry: [write],
      rz: [read],
      cx: [read, write],
      cz: [read, read],
      cp: [read, read],
      crz: [read, read],
      swap: [write, write],
      measure: [write],
    };
    const objects = new Set(r.objectIds),
      index = new Map<string, number>(),
      accesses: Array<Map<string, QsmAccessMode>> = [];
    for (const [i, op] of r.operations.entries()) {
      if (
        !validId(op.id) ||
        index.has(op.id) ||
        !safe(op.durationTicks, 1) ||
        op.operands.some((x) => !objects.has(x)) ||
        new Set(op.operands).size !== op.operands.length ||
        (op.dependsOn && new Set(op.dependsOn).size !== op.dependsOn.length) ||
        (op.gate === 'measure' && op.resultSlot === undefined) ||
        (op.resultSlot !== undefined && (op.gate !== 'measure' || !validId(op.resultSlot)))
      )
        return mismatch('Original QSM operation invalid');
      const m =
        op.gate === 'opaque' && op.operands.length > 0
          ? Array<QsmAccessMode>(op.operands.length).fill(write)
          : Object.hasOwn(catalogue, op.gate)
            ? catalogue[op.gate]
            : undefined;
      if (m?.length !== op.operands.length)
        return mismatch('Original QSM gate arity or catalogue mismatch');
      if ((op.dependsOn ?? []).some((x) => !index.has(x)))
        return mismatch('Original explicit QSM dependency is not earlier');
      index.set(op.id, i);
      accesses.push(new Map(op.operands.map((x, k) => [x, m[k]!] as const)));
    }
    const finish: number[] = [],
      rows = [];
    for (const [i, op] of r.operations.entries()) {
      const now = accesses[i]!,
        explicit = new Set(op.dependsOn ?? []),
        direct = new Set<number>();
      for (const d of explicit) direct.add(index.get(d)!);
      for (const [object, mode] of now) {
        for (let j = i - 1; j >= 0; j--) {
          const prior = accesses[j]!.get(object);
          if (prior === write) {
            direct.add(j);
            break;
          }
          if (prior === read && mode === write) direct.add(j);
        }
      }
      if (op.resultSlot !== undefined) {
        for (let j = i - 1; j >= 0; j--) {
          if (r.operations[j]!.resultSlot === op.resultSlot) {
            direct.add(j);
            break;
          }
        }
      }
      let earliestStartTick = 0;
      for (let j = 0; j < i; j++) {
        const past = r.operations[j]!,
          prior = accesses[j]!,
          conflict = [...now].some(([object, mode]) => {
            const earlier = prior.get(object);
            return earlier !== undefined && (mode === write || earlier === write);
          });
        if (
          conflict ||
          explicit.has(past.id) ||
          (op.resultSlot !== undefined && op.resultSlot === past.resultSlot)
        )
          earliestStartTick = Math.max(earliestStartTick, finish[j]!);
      }
      const earliestFinishTick = earliestStartTick + op.durationTicks;
      if (!safe(earliestFinishTick, 1))
        return mismatch('Original QSM logical ticks exceed integer bound');
      finish.push(earliestFinishTick);
      rows.push({
        id: op.id,
        accesses: [...now].map(([objectId, mode]) => ({ objectId, mode })),
        predecessorIds: [...direct].sort((a, b) => a - b).map((j) => r.operations[j]!.id),
        earliestStartTick,
        earliestFinishTick,
      });
    }
    const expected = {
        rows,
        requiredWork: String(work),
        unconstrainedLogicalMakespanTicks: finish.reduce((m, v) => Math.max(m, v), 0),
        opaqueGateAccessConservative: true as const,
        communicationOrHardwareCapacityIncluded: false as const,
        quantumStateCloned: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-QSM-access-DAG') ||
      !Object.is(
        p.scope,
        'finite-declared-QSM-read-write-access-conflict-DAG-and-unconstrained-tick-lower-bound',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original independent all-pair conflict schedule or provenance differs');
    return {
      status: 'verified-declared-QSM-access-DAG' as const,
      certificate: {
        artifactDigest: digest,
        rows,
        unconstrainedLogicalMakespanTicks: expected.unconstrainedLogicalMakespanTicks,
        communicationOrHardwareCapacityIncluded: false as const,
        quantumStateCloned: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
