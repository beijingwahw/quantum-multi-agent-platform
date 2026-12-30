/** Bounded straight-line resource/typing verifier motivated by
 * arXiv:2611.13301v1 Sections 3–4. Not MLIR lowering or a fault model. */
type Clifford1 = 'h' | 'x' | 'y' | 'z' | 's' | 'sdg';
type Clifford2 = 'cx' | 'cz';
type MagicKind = 'T' | 'CCZ';
export interface FtLogicalCodeType {
  readonly id: string;
  readonly family: string;
  readonly distance: number;
  readonly physicalBlockQubits: number;
  readonly syndromeBits: number;
  readonly temporarySyndromeQubits: number;
  readonly allowedCliffords: ReadonlyArray<Clifford1 | Clifford2>;
}
interface Timed {
  readonly id: string;
  readonly cycle: number;
  readonly duration: number;
}
export type TypedFtLogicalOperation = Timed &
  (
    | { readonly kind: 'init'; readonly codeId: string; readonly output: string }
    | {
        readonly kind: 'clifford1';
        readonly gate: Clifford1;
        readonly input: string;
        readonly output: string;
        readonly conditionBit?: string;
      }
    | {
        readonly kind: 'clifford2';
        readonly gate: Clifford2;
        readonly inputs: readonly [string, string];
        readonly outputs: readonly [string, string];
      }
    | {
        readonly kind: 'prepare-magic';
        readonly codeId: string;
        readonly magic: MagicKind;
        readonly output: string;
        readonly resourceQubits: number;
        readonly workspaceQubits?: number;
      }
    | {
        readonly kind: 'distill-15-to-1';
        readonly inputs: readonly string[];
        readonly output: string;
        readonly outputQubits: number;
        readonly workspaceQubits: number;
      }
    | {
        readonly kind: 'inject-t';
        readonly input: string;
        readonly magicInput: string;
        readonly output: string;
      }
    | {
        readonly kind: 'inject-ccz';
        readonly inputs: readonly [string, string, string];
        readonly magicInput: string;
        readonly outputs: readonly [string, string, string];
      }
    | {
        readonly kind: 'extract-syndrome';
        readonly input: string;
        readonly output: string;
        readonly syndrome: string;
        readonly bits: number;
      }
    | {
        readonly kind: 'correct';
        readonly input: string;
        readonly syndrome: string;
        readonly output: string;
      }
    | {
        readonly kind: 'defer-correction';
        readonly input: string;
        readonly syndrome: string;
        readonly output: string;
        readonly frame: string;
      }
    | {
        readonly kind: 'apply-frame';
        readonly input: string;
        readonly frame: string;
        readonly output: string;
      }
    | { readonly kind: 'measure'; readonly input: string; readonly outputBit: string }
    | { readonly kind: 'dealloc'; readonly input: string }
  );
export interface TypedFtLogicalIrRequest {
  readonly codes: readonly FtLogicalCodeType[];
  /** Program order must be topological for value dependencies. Cycles are
   * half-open resource occupancy intervals, independent of listing order. */
  readonly operations: readonly TypedFtLogicalOperation[];
  readonly returnedLogicalValues: readonly string[];
}
interface LogicalValue {
  readonly kind: 'logical';
  readonly code: FtLogicalCodeType;
  readonly block: string;
  readonly ready: number;
  readonly pending?: { readonly kind: 'syndrome' | 'frame'; readonly id: string };
}
interface MagicValue {
  readonly kind: 'magic';
  readonly magic: MagicKind;
  readonly code: FtLogicalCodeType;
  readonly block: string;
  readonly ready: number;
}
interface SyndromeValue {
  readonly kind: 'syndrome';
  readonly logical: string;
  readonly code: FtLogicalCodeType;
  readonly ready: number;
}
interface FrameValue {
  readonly kind: 'frame';
  readonly logical: string;
  readonly code: FtLogicalCodeType;
  readonly ready: number;
}
interface BitValue {
  readonly kind: 'bit';
  readonly ready: number;
}
type Value = LogicalValue | MagicValue | SyndromeValue | FrameValue | BitValue;
interface Resource {
  readonly start: number;
  readonly qubits: number;
  readonly resourceKind: 'logical' | 'magic' | 'workspace';
  end?: number;
}
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const oneGates = new Set<string>(['h', 'x', 'y', 'z', 's', 'sdg']);
const twoGates = new Set<string>(['cx', 'cz']);
export function verifyTypedFtLogicalIr(r: TypedFtLogicalIrRequest) {
  if (!int(r.codes.length, 1, 32) || !int(r.operations.length, 1, 100000))
    throw new RangeError('Invalid bounded FT logical program');
  const codes = new Map<string, FtLogicalCodeType>();
  for (const code of r.codes) {
    if (
      !code.id ||
      !code.family ||
      codes.has(code.id) ||
      !int(code.distance, 1, 10000) ||
      !int(code.physicalBlockQubits, 1, 1_000_000) ||
      !int(code.syndromeBits, 1, 1_000_000) ||
      !int(code.temporarySyndromeQubits, 0, 1_000_000) ||
      new Set(code.allowedCliffords).size !== code.allowedCliffords.length ||
      code.allowedCliffords.some((g) => !oneGates.has(g) && !twoGates.has(g))
    )
      throw new RangeError('Invalid declared logical ECC type');
    codes.set(code.id, code);
  }
  const live = new Map<string, Value>(),
    ids = new Set<string>(),
    opIds = new Set<string>(),
    resources = new Map<string, Resource>();
  let makespan = 0,
    logicalGates = 0,
    magicPrepared = 0,
    magicConsumed = 0,
    distillations = 0,
    syndromeExtractions = 0,
    physicalCorrections = 0,
    deferredFrames = 0;
  let cycle = 0,
    end = 0,
    operationId = '';
  function fail(message: string): never {
    throw new RangeError(`FT logical IR ${operationId}: ${message}`);
  }
  function put(id: string, value: Value) {
    if (!id || ids.has(id)) fail('duplicate or empty SSA value');
    ids.add(id);
    live.set(id, value);
  }
  function take<K extends Value['kind']>(id: string, kind: K): Extract<Value, { kind: K }> {
    const value = live.get(id);
    if (value === undefined || value.kind !== kind || value.ready > cycle)
      fail('unavailable, wrong-type or consumed SSA input ' + id);
    live.delete(id);
    return value as Extract<Value, { kind: K }>;
  }
  function logical(id: string, permitPending = false) {
    const w = take(id, 'logical');
    if (w.pending !== undefined && !permitPending) fail('unresolved syndrome or Pauli frame');
    return w;
  }
  function code(id: string) {
    const c = codes.get(id);
    if (c === undefined) fail('unknown ECC type');
    return c;
  }
  function same(a: FtLogicalCodeType, b: FtLogicalCodeType) {
    if (a.id !== b.id) fail('incompatible ECC types');
  }
  function gateAllowed(value: LogicalValue, gate: Clifford1 | Clifford2) {
    if (!value.code.allowedCliffords.includes(gate))
      fail('gate not declared supported by ECC type');
  }
  function allocate(
    block: string,
    qubits: number,
    resourceKind: Resource['resourceKind'],
    start = cycle,
  ) {
    if (!int(qubits, 1, 1_000_000) || resources.has(block))
      fail('invalid or duplicate physical resource block');
    resources.set(block, { start, qubits, resourceKind });
  }
  function close(block: string) {
    const b = resources.get(block);
    if (b === undefined || b.end !== undefined || end < b.start) fail('invalid resource lifetime');
    b.end = end;
  }
  function workspace(qubits: number) {
    if (!int(qubits, 0, 1_000_000)) fail('invalid temporary workspace');
    if (qubits !== 0) {
      const block = 'workspace:' + operationId;
      allocate(block, qubits, 'workspace');
      close(block);
    }
  }
  function renew(id: string, value: LogicalValue, pending?: LogicalValue['pending']) {
    put(id, {
      kind: 'logical',
      code: value.code,
      block: value.block,
      ready: end,
      ...(pending === undefined ? {} : { pending }),
    });
  }
  function pairIds(inputs: readonly string[], outputs: readonly string[], arity: number) {
    if (
      inputs.length !== arity ||
      outputs.length !== arity ||
      new Set(inputs).size !== arity ||
      new Set(outputs).size !== arity
    )
      fail('wrong or aliased logical arity');
  }
  function magic(id: string, kind: MagicKind, c: FtLogicalCodeType) {
    const m = take(id, 'magic');
    if (m.magic !== kind) fail('wrong magic-state type');
    same(m.code, c);
    close(m.block);
    magicConsumed++;
  }
  for (const op of r.operations) {
    operationId = op.id;
    if (
      !op.id ||
      opIds.has(op.id) ||
      !int(op.cycle, 0, 1_000_000_000) ||
      !int(op.duration, 1, 1_000_000)
    )
      fail('invalid operation ID or cycle');
    opIds.add(op.id);
    cycle = op.cycle;
    end = cycle + op.duration;
    makespan = Math.max(makespan, end);
    switch (op.kind) {
      case 'init': {
        const c = code(op.codeId),
          block = 'logical:' + op.output;
        allocate(block, c.physicalBlockQubits, 'logical');
        put(op.output, { kind: 'logical', code: c, block, ready: end });
        break;
      }
      case 'clifford1': {
        if (!oneGates.has(op.gate)) fail('invalid single Clifford');
        if (op.conditionBit !== undefined) {
          const bit = live.get(op.conditionBit);
          if (bit?.kind !== 'bit' || bit.ready > cycle) fail('unavailable feed-forward bit');
        }
        const w = logical(op.input);
        gateAllowed(w, op.gate);
        renew(op.output, w);
        logicalGates++;
        break;
      }
      case 'clifford2': {
        if (!twoGates.has(op.gate)) fail('invalid two-qubit Clifford');
        pairIds(op.inputs, op.outputs, 2);
        const [a, b] = op.inputs.map((id) => logical(id));
        same(a!.code, b!.code);
        gateAllowed(a!, op.gate);
        gateAllowed(b!, op.gate);
        renew(op.outputs[0], a!);
        renew(op.outputs[1], b!);
        logicalGates++;
        break;
      }
      case 'prepare-magic': {
        const magicKind: unknown = op.magic;
        if (magicKind !== 'T' && magicKind !== 'CCZ') fail('invalid magic state');
        const c = code(op.codeId),
          block = 'magic:' + op.output;
        allocate(block, op.resourceQubits, 'magic');
        workspace(op.workspaceQubits ?? 0);
        put(op.output, { kind: 'magic', magic: op.magic, code: c, block, ready: end });
        magicPrepared++;
        break;
      }
      case 'distill-15-to-1': {
        if (op.inputs.length !== 15 || new Set(op.inputs).size !== 15)
          fail('distillation must consume 15 distinct T resources');
        const first = take(op.inputs[0]!, 'magic');
        if (first.magic !== 'T') fail('distillation requires T resources');
        close(first.block);
        magicConsumed++;
        for (const id of op.inputs.slice(1)) magic(id, 'T', first.code);
        workspace(op.workspaceQubits);
        const block = 'magic:' + op.output;
        allocate(block, op.outputQubits, 'magic', end);
        put(op.output, { kind: 'magic', magic: 'T', code: first.code, block, ready: end });
        magicPrepared++;
        distillations++;
        break;
      }
      case 'inject-t': {
        const w = logical(op.input);
        magic(op.magicInput, 'T', w.code);
        renew(op.output, w);
        logicalGates++;
        break;
      }
      case 'inject-ccz': {
        pairIds(op.inputs, op.outputs, 3);
        const ws = op.inputs.map((id) => logical(id));
        for (const w of ws.slice(1)) same(w.code, ws[0]!.code);
        magic(op.magicInput, 'CCZ', ws[0]!.code);
        op.outputs.forEach((id, i) => {
          renew(id, ws[i]!);
        });
        logicalGates++;
        break;
      }
      case 'extract-syndrome': {
        const w = logical(op.input);
        if (op.bits !== w.code.syndromeBits) fail('syndrome width does not match ECC');
        workspace(w.code.temporarySyndromeQubits);
        renew(op.output, w, { kind: 'syndrome', id: op.syndrome });
        put(op.syndrome, { kind: 'syndrome', logical: op.output, code: w.code, ready: end });
        syndromeExtractions++;
        break;
      }
      case 'correct':
      case 'defer-correction': {
        const w = logical(op.input, true),
          s = take(op.syndrome, 'syndrome');
        if (
          w.pending?.kind !== 'syndrome' ||
          w.pending.id !== op.syndrome ||
          s.logical !== op.input
        )
          fail('stale or cross-logical syndrome');
        same(w.code, s.code);
        if (op.kind === 'correct') {
          renew(op.output, w);
          physicalCorrections++;
        } else {
          renew(op.output, w, { kind: 'frame', id: op.frame });
          put(op.frame, { kind: 'frame', logical: op.output, code: w.code, ready: end });
          deferredFrames++;
        }
        break;
      }
      case 'apply-frame': {
        const w = logical(op.input, true),
          f = take(op.frame, 'frame');
        if (w.pending?.kind !== 'frame' || w.pending.id !== op.frame || f.logical !== op.input)
          fail('stale or cross-logical frame');
        same(w.code, f.code);
        renew(op.output, w);
        physicalCorrections++;
        break;
      }
      case 'measure': {
        const w = logical(op.input);
        close(w.block);
        put(op.outputBit, { kind: 'bit', ready: end });
        break;
      }
      case 'dealloc': {
        const w = logical(op.input);
        close(w.block);
        break;
      }
      default:
        fail('unknown logical operation');
    }
  }
  operationId = 'return';
  const returned = new Set(r.returnedLogicalValues);
  if (returned.size !== r.returnedLogicalValues.length) fail('duplicate returned logical value');
  for (const [id, value] of live) {
    if (value.kind === 'bit') continue;
    if (value.kind !== 'logical' || value.pending !== undefined || !returned.has(id))
      fail('unconsumed linear resource or unresolved correction');
    returned.delete(id);
  }
  if (returned.size !== 0) fail('returned unknown or already consumed logical value');
  const deltas = new Map<number, { physical: number; logical: number; magic: number }>();
  function event(t: number, b: Resource, sign: number) {
    const x = deltas.get(t) ?? { physical: 0, logical: 0, magic: 0 };
    x.physical += sign * b.qubits;
    if (b.resourceKind === 'logical') x.logical += sign;
    if (b.resourceKind === 'magic') x.magic += sign;
    deltas.set(t, x);
  }
  for (const b of resources.values()) {
    event(b.start, b, 1);
    if (b.end !== undefined) event(b.end, b, -1);
  }
  let physical = 0,
    logicalBlocks = 0,
    magicStates = 0,
    peakPhysicalQubits = 0,
    peakLogicalBlocks = 0,
    peakMagicStates = 0;
  for (const [, delta] of [...deltas].sort((a, b) => a[0] - b[0])) {
    physical += delta.physical;
    logicalBlocks += delta.logical;
    magicStates += delta.magic;
    if (physical < 0 || logicalBlocks < 0 || magicStates < 0)
      throw new Error('FT resource lifetime invariant');
    peakPhysicalQubits = Math.max(peakPhysicalQubits, physical);
    peakLogicalBlocks = Math.max(peakLogicalBlocks, logicalBlocks);
    peakMagicStates = Math.max(peakMagicStates, magicStates);
  }
  return {
    status: 'validated' as const,
    makespan,
    logicalGates,
    magicPrepared,
    magicConsumed,
    distillations,
    syndromeExtractions,
    physicalCorrections,
    deferredFrames,
    peakPhysicalQubits,
    peakLogicalBlocks,
    peakMagicStates,
    returnedLogicalBlocks: logicalBlocks,
    scope: 'typed-logical-ssa-and-declared-resource-lifetime-ledger' as const,
  };
}
