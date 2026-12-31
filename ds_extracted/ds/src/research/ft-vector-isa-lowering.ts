import { createHash } from 'node:crypto';
import { scheduleAffineFeedforward } from './affine-feedforward-schedule.js';
import type { AffineParity } from './symbolic-pauli-frame.js';
/** Fixed-cycle vector controller lowering inspired by Q-CAST. The result is
 * a declared packet/resource ledger, not executable RISC-V or a gem5 simulation. */
type Opcode =
  'h' | 'x' | 'z' | 's' | 'sdg' | 't' | 'tdg' | 'cx' | 'cz' | 'swap' | 'reset' | 'measure';
export interface FtVectorCondition {
  readonly bit: number;
  readonly value: 0 | 1;
}
export interface FtVectorIsaOperation {
  readonly id: string;
  readonly cycle: number;
  readonly opcode: Opcode;
  readonly qubits: readonly number[];
  readonly measurementBit?: number;
  readonly condition?: FtVectorCondition;
}
export interface FtVectorIsaRequest {
  readonly contextId: string;
  readonly physicalQubits: number;
  readonly vectorRegisterBits: number;
  readonly addressElementBits: 8 | 16 | 32;
  readonly registerGrouping: 1 | 2 | 4 | 8;
  readonly operations: readonly FtVectorIsaOperation[];
  readonly maximumPacketsPerCycle: number;
  readonly maximumOperandLoadsPerCycle: number;
  readonly maximumReadoutBitsPerCycle: number;
}
const single = new Set<Opcode>(['h', 'x', 'z', 's', 'sdg', 't', 'tdg', 'reset', 'measure']);
const double = new Set<Opcode>(['cx', 'cz', 'swap']);
const nonneg = (v: number) => Number.isSafeInteger(v) && v >= 0;
const pos = (v: number) => nonneg(v) && v > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
export function lowerFtVectorIsa(r: FtVectorIsaRequest) {
  return lowerWithVerifiedDerivedBits(r, new Map<number, number>());
}
function lowerWithVerifiedDerivedBits(
  r: FtVectorIsaRequest,
  derivedReady: ReadonlyMap<number, number>,
) {
  const bits: number = r.addressElementBits,
    group: number = r.registerGrouping;
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !pos(r.physicalQubits) ||
    ![8, 16, 32].includes(bits) ||
    r.physicalQubits > 2 ** bits ||
    ![1, 2, 4, 8].includes(group) ||
    !pos(r.vectorRegisterBits) ||
    r.vectorRegisterBits > 65536 ||
    r.vectorRegisterBits % bits !== 0 ||
    !isArray(r.operations) ||
    r.operations.length > 200000 ||
    !nonneg(r.maximumPacketsPerCycle) ||
    !nonneg(r.maximumOperandLoadsPerCycle) ||
    !nonneg(r.maximumReadoutBitsPerCycle)
  )
    throw new RangeError('Invalid bounded vector controller request');
  const maxLanes = (r.vectorRegisterBits / bits) * group,
    ids = new Set<string>(),
    bitsProduced = new Map<number, number>();
  const cycles = new Map<number, FtVectorIsaOperation[]>(),
    used = new Map<number, Set<number>>();
  for (const op of r.operations) {
    const raw: unknown = op;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      typeof op.id !== 'string' ||
      !op.id.trim() ||
      ids.has(op.id) ||
      !nonneg(op.cycle) ||
      (!single.has(op.opcode) && !double.has(op.opcode)) ||
      !isArray(op.qubits) ||
      op.qubits.length !== (double.has(op.opcode) ? 2 : 1) ||
      !op.qubits.every((q) => nonneg(q) && q < r.physicalQubits) ||
      new Set(op.qubits).size !== op.qubits.length
    )
      throw new RangeError('Invalid vector controller operation');
    ids.add(op.id);
    const c = op.condition;
    if (c !== undefined) {
      const rawC: unknown = c;
      if (rawC === null || typeof rawC !== 'object')
        throw new RangeError('Invalid feed-forward condition');
      const val: unknown = c.value;
      if (!nonneg(c.bit) || (val !== 0 && val !== 1))
        throw new RangeError('Invalid feed-forward condition');
    }
    if (op.opcode === 'measure') {
      if (
        op.measurementBit === undefined ||
        !nonneg(op.measurementBit) ||
        bitsProduced.has(op.measurementBit) ||
        c !== undefined
      )
        throw new RangeError('Invalid or duplicate measurement output');
      bitsProduced.set(op.measurementBit, op.cycle);
    } else if (op.measurementBit !== undefined)
      throw new RangeError('Nonmeasurement cannot produce readout bit');
    const occupied = used.get(op.cycle) ?? new Set<number>();
    for (const q of op.qubits) {
      if (occupied.has(q)) throw new RangeError('Overlapping physical operations in fixed cycle');
      occupied.add(q);
    }
    used.set(op.cycle, occupied);
    const list = cycles.get(op.cycle) ?? [];
    list.push({
      ...op,
      qubits: [...op.qubits],
      ...(c === undefined ? {} : { condition: { ...c } }),
    });
    cycles.set(op.cycle, list);
  }
  const packets = [];
  const ledgers = [];
  let scalarInstructions = 0,
    operandLoads = 0,
    vectorLengthChanges = 0,
    lastLength = 0;
  const seen = new Set<string>();
  for (const [cycle, ops] of [...cycles].sort((a, b) => a[0] - b[0])) {
    const groups = new Map<string, FtVectorIsaOperation[]>();
    for (const op of ops) {
      if (op.condition !== undefined) {
        const producer = bitsProduced.get(op.condition.bit),
          derived = derivedReady.get(op.condition.bit);
        if (producer === undefined ? derived === undefined || derived > cycle : producer >= cycle)
          throw new RangeError('Noncausal or missing readout dependency');
      }
      const key = JSON.stringify([
        op.opcode,
        op.condition?.bit ?? null,
        op.condition?.value ?? null,
      ]);
      const list = groups.get(key) ?? [];
      list.push(op);
      groups.set(key, list);
    }
    let count = 0,
      loads = 0,
      readout = 0,
      minPackets = 0;
    for (const chunk of groups.values()) {
      const first = chunk[0]!,
        limit = first.opcode === 'measure' ? Math.min(32, maxLanes) : maxLanes;
      minPackets += Math.ceil(chunk.length / limit);
      for (let i = 0; i < chunk.length; i += limit) {
        const selected = chunk.slice(i, i + limit),
          laneCount = selected.length,
          arity = first.qubits.length;
        if (lastLength !== laneCount) {
          vectorLengthChanges++;
          lastLength = laneCount;
        }
        const operands = Array.from({ length: arity }, (_, j) =>
          selected.map((op) => op.qubits[j]!),
        );
        const readoutMap =
          first.opcode === 'measure'
            ? selected.map((op, lane) => ({ lane, classicalBit: op.measurementBit! }))
            : [];
        for (const [lane, op] of selected.entries()) {
          if (
            seen.has(op.id) ||
            op.opcode !== first.opcode ||
            op.cycle !== cycle ||
            operands.some((v, j) => v[lane] !== op.qubits[j])
          )
            throw new Error('Vector packet replay mismatch');
          seen.add(op.id);
        }
        packets.push({
          cycle,
          opcode: first.opcode,
          condition: first.condition ?? null,
          laneCount,
          operationIds: selected.map((op) => op.id),
          operandVectors: operands,
          readoutMap,
        });
        scalarInstructions += laneCount;
        count++;
        loads += arity;
        readout += readoutMap.length;
      }
    }
    if (count !== minPackets) throw new Error('Fixed-group packet lower bound mismatch');
    operandLoads += loads;
    ledgers.push({
      cycle,
      scalarInstructions: ops.length,
      vectorPackets: count,
      minimumPacketsForFixedGroups: minPackets,
      operandVectorLoads: loads,
      readoutBits: readout,
      admitted:
        count <= r.maximumPacketsPerCycle &&
        loads <= r.maximumOperandLoadsPerCycle &&
        readout <= r.maximumReadoutBitsPerCycle,
    });
  }
  if (seen.size !== ids.size || scalarInstructions !== ids.size)
    throw new Error('Incomplete vector lowering population');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    maxLanes,
    scalarInstructions,
    vectorPackets: packets.length,
    operandVectorLoads: operandLoads,
    vectorLengthChanges,
    packets,
    cycles: ledgers,
    meetsDeclaredCapacity: ledgers.every((x) => x.admitted),
    minimumPacketsWithinFixedGroups: true as const,
    scope: 'fixed-cycle-declared-vector-packet-ledger' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}

export interface FtVectorAffineOperation extends FtVectorIsaOperation {
  /** Raw measurement bit names are `b:<classicalBit>`. */
  readonly affineCondition?: { readonly expression: AffineParity; readonly value: 0 | 1 };
}
export interface FtVectorAffineRequest extends Omit<FtVectorIsaRequest, 'operations'> {
  readonly operations: readonly FtVectorAffineOperation[];
  readonly affineSchedule: {
    readonly xorStartsPerCycle: number;
    readonly xorLatency: number;
    readonly maxNodes: number;
    readonly maxParityWork?: number;
  };
}
/** Bind an affine Pauli-frame condition to actual measurement producers in
 * the fixed-cycle vector lowering. Derived bits are accepted internally
 * only after classical schedule replay, never through an unverified list
 * of externally declared ready bits. Classical deadlines are hard: no
 * vector witness is emitted when an XOR result would be late.
 */
export function lowerFtVectorIsaWithAffineFeedforward(r: FtVectorAffineRequest) {
  const { operations, affineSchedule, ...base } = r;
  const clean = operations.map(({ affineCondition: _, ...op }) => op);
  // First validate original physical operation identity, shape, occupancy
  // and legacy raw-bit causality; affine conditions cannot erase malformed IR.
  const baseline = lowerFtVectorIsa({ ...base, operations: clean });
  const conditions = operations.flatMap((op) => {
    if (op.affineCondition === undefined) return [];
    const value: unknown = op.affineCondition.value;
    if (op.condition !== undefined || op.opcode === 'measure' || (value !== 0 && value !== 1))
      throw new RangeError('Invalid or mixed affine vector condition');
    return [{ id: op.id, expression: op.affineCondition.expression, deadlineCycle: op.cycle }];
  });
  const sourceDigest = createHash('sha256').update(JSON.stringify(r)).digest('hex');
  if (conditions.length === 0)
    return {
      status: 'lowered' as const,
      sourceDigest,
      classicalSchedule: null,
      derivedBitMap: [],
      constantSkippedOperationIds: [],
      vector: baseline,
      meetsDeclaredCapacity: baseline.meetsDeclaredCapacity,
    };
  const referenced = new Set(conditions.flatMap((c) => c.expression.bits));
  const raw = new Map<string, number>();
  let maxBit = -1;
  const rawBits = operations.flatMap((op) => {
    if (op.opcode !== 'measure') return [];
    const bit = op.measurementBit!,
      id = 'b:' + bit;
    raw.set(id, bit);
    maxBit = Math.max(maxBit, bit);
    return referenced.has(id) ? [{ id, readyCycle: op.cycle + 1 }] : [];
  });
  const classicalSchedule = scheduleAffineFeedforward({ ...affineSchedule, rawBits, conditions });
  if (!classicalSchedule.allDeadlinesMet)
    return {
      status: 'classical-deadline-missed' as const,
      sourceDigest,
      classicalSchedule,
      derivedBitMap: [],
      constantSkippedOperationIds: [],
      vector: null,
      meetsDeclaredCapacity: false,
    };
  const derivedReady = new Map<number, number>(),
    derivedBitMap = classicalSchedule.xorOperations.map((op) => {
      const bit = ++maxBit;
      if (!Number.isSafeInteger(bit)) throw new RangeError('No safe derived classical bit ID');
      raw.set(op.id, bit);
      derivedReady.set(bit, op.readyCycle);
      return { id: op.id, classicalBit: bit, readyCycle: op.readyCycle };
    });
  const lookup = new Map(classicalSchedule.conditions.map((c) => [c.id, c]));
  const constantSkippedOperationIds: string[] = [];
  const lowered: FtVectorIsaOperation[] = operations.flatMap(({ affineCondition, ...op }) => {
    if (affineCondition === undefined) return [op];
    const c = lookup.get(op.id)!;
    if (c.bit === null) {
      if (Number(c.invert) !== affineCondition.value) {
        constantSkippedOperationIds.push(op.id);
        return [];
      }
      return [op];
    }
    const bit = raw.get(c.bit);
    if (bit === undefined) throw new Error('Affine vector bit mapping invariant');
    return [
      { ...op, condition: { bit, value: (affineCondition.value ^ Number(c.invert)) as 0 | 1 } },
    ];
  });
  const vector = lowerWithVerifiedDerivedBits({ ...base, operations: lowered }, derivedReady);
  if (vector.scalarInstructions + constantSkippedOperationIds.length !== operations.length)
    throw new Error('Affine vector population replay mismatch');
  return {
    status: 'lowered' as const,
    sourceDigest,
    classicalSchedule,
    derivedBitMap,
    constantSkippedOperationIds,
    vector,
    meetsDeclaredCapacity: vector.meetsDeclaredCapacity,
  };
}
