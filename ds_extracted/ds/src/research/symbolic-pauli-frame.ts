/** Exact affine GF(2) Pauli-frame tracking in the Clifford subset, motivated
 * by arXiv:2611.13301v1 Section 4.4. No physical gate-time or decoding claim.
 */
export interface AffineParity {
  readonly constant: 0 | 1;
  readonly bits: readonly string[];
}
type FrameGate = 'h' | 's' | 'sdg' | 'x' | 'y' | 'z' | 'cx' | 'cz' | 'swap' | 't' | 'tdg' | 'ccz';
type Timed = { readonly id: string; readonly cycle: number };
export type SymbolicFrameOperation = Timed &
  (
    | {
        readonly kind: 'correction';
        readonly qubit: number;
        readonly x: AffineParity;
        readonly z: AffineParity;
      }
    | {
        readonly kind: 'gate';
        readonly gate: FrameGate;
        readonly qubits: readonly number[];
        readonly condition?: { readonly bit: string; readonly value: 0 | 1 };
      }
    | {
        readonly kind: 'measure';
        readonly qubit: number;
        readonly basis: 'X' | 'Y' | 'Z';
        readonly rawBit: string;
        readonly logicalBit: string;
        readonly latency: number;
      }
    | { readonly kind: 'reset'; readonly qubit: number }
  );
export interface SymbolicPauliFrameRequest {
  readonly qubits: number;
  readonly externalBits: ReadonlyArray<{ readonly id: string; readonly readyCycle: number }>;
  readonly operations: readonly SymbolicFrameOperation[];
  readonly maxParityWork: number;
}
interface Frame {
  readonly x: AffineParity;
  readonly z: AffineParity;
}
const zero: AffineParity = { constant: 0, bits: [] };
const clear = (): Frame => ({ x: zero, z: zero });
const int = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
const empty = (p: AffineParity) => p.constant === 0 && p.bits.length === 0;
const equals = (a: AffineParity, b: AffineParity) =>
  a.constant === b.constant &&
  a.bits.length === b.bits.length &&
  a.bits.every((x, i) => x === b.bits[i]);
const single = new Set<FrameGate>(['h', 's', 'sdg', 'x', 'y', 'z', 't', 'tdg']);
const double = new Set<FrameGate>(['cx', 'cz', 'swap']);
export function compileSymbolicPauliFrame(r: SymbolicPauliFrameRequest) {
  const n = r.qubits;
  if (
    !int(n, 1, 128) ||
    !int(r.externalBits.length, 0, 4096) ||
    !int(r.operations.length, 0, 100000) ||
    !int(r.maxParityWork, 1, 10_000_000)
  )
    throw new RangeError('Invalid bounded Pauli-frame program');
  const aliases = new Map<string, { parity: AffineParity; ready: number }>(),
    ids = new Set<string>(),
    active = Array<boolean>(n).fill(true),
    frames = Array.from({ length: n }, clear);
  for (const bit of r.externalBits) {
    if (!bit.id || aliases.has(bit.id) || !int(bit.readyCycle, 0, 1_000_000_000))
      throw new RangeError('Invalid external frame bit');
    aliases.set(bit.id, { parity: { constant: 0, bits: [bit.id] }, ready: bit.readyCycle });
  }
  let work = 0,
    cycle = 0,
    previous = -1;
  const physicalCorrections: Array<{
    beforeOperation: string;
    qubit: number;
    pauli: 'X' | 'Y' | 'Z';
    parity: AffineParity;
  }> = [];
  const measurements: Array<{
    operation: string;
    rawBit: string;
    logicalBit: string;
    flip: AffineParity;
    expression: AffineParity;
    readyCycle: number;
  }> = [];
  const gates: Array<{
    operation: string;
    gate: FrameGate;
    qubits: readonly number[];
    resolvedCondition?: { expression: AffineParity; value: 0 | 1 };
  }> = [];
  function xor(a: AffineParity, b: AffineParity): AffineParity {
    work += a.bits.length + b.bits.length + 1;
    if (work > r.maxParityWork) throw new RangeError('Pauli-frame parity work budget exceeded');
    const bits = new Set(a.bits);
    for (const x of b.bits)
      if (bits.has(x)) bits.delete(x);
      else bits.add(x);
    return { constant: (a.constant ^ b.constant) as 0 | 1, bits: [...bits].sort() };
  }
  function resolve(id: string): AffineParity {
    const value = aliases.get(id);
    if (value === undefined || value.ready > cycle)
      throw new RangeError('Unavailable or premature frame bit');
    return value.parity;
  }
  function expression(p: AffineParity): AffineParity {
    const c: unknown = p.constant;
    if ((c !== 0 && c !== 1) || p.bits.length > 4096) throw new RangeError('Invalid affine parity');
    return p.bits.reduce<AffineParity>((v, id) => xor(v, resolve(id)), {
      constant: p.constant,
      bits: [],
    });
  }
  function available(q: number) {
    if (!int(q, 0, n - 1) || !active[q])
      throw new RangeError('Inactive or invalid Pauli-frame qubit');
  }
  function flush(id: string, q: number) {
    const frame = frames[q]!;
    if (!empty(frame.x) && equals(frame.x, frame.z)) {
      physicalCorrections.push({ beforeOperation: id, qubit: q, pauli: 'Y', parity: frame.x });
    } else {
      if (!empty(frame.x))
        physicalCorrections.push({ beforeOperation: id, qubit: q, pauli: 'X', parity: frame.x });
      if (!empty(frame.z))
        physicalCorrections.push({ beforeOperation: id, qubit: q, pauli: 'Z', parity: frame.z });
    }
    frames[q] = clear();
  }
  const occupied = new Set<number>();
  function occupy(q: number) {
    if (occupied.has(q))
      throw new RangeError('Overlapping frame circuit operations at the same cycle');
    occupied.add(q);
  }
  for (const op of r.operations) {
    if (!op.id || ids.has(op.id) || !int(op.cycle, 0, 1_000_000_000) || op.cycle < previous)
      throw new RangeError('Invalid or unsorted frame operation');
    ids.add(op.id);
    cycle = op.cycle;
    if (cycle !== previous) occupied.clear();
    previous = cycle;
    switch (op.kind) {
      case 'correction': {
        available(op.qubit);
        const f = frames[op.qubit]!;
        frames[op.qubit] = { x: xor(f.x, expression(op.x)), z: xor(f.z, expression(op.z)) };
        break;
      }
      case 'gate': {
        const count = single.has(op.gate) ? 1 : double.has(op.gate) ? 2 : op.gate === 'ccz' ? 3 : 0;
        if (count === 0 || op.qubits.length !== count || new Set(op.qubits).size !== count)
          throw new RangeError('Invalid frame gate arity');
        for (const q of op.qubits) {
          available(q);
          occupy(q);
        }
        if (op.condition !== undefined) {
          const value: unknown = op.condition.value;
          if (value !== 0 && value !== 1) throw new RangeError('Invalid frame gate condition');
          const condition = resolve(op.condition.bit);
          // Conditional Clifford conjugation can produce products of
          // classical bits, beyond affine parity. Materialize first.
          for (const q of op.qubits) flush(op.id, q);
          gates.push({
            operation: op.id,
            gate: op.gate,
            qubits: [...op.qubits],
            resolvedCondition: { expression: condition, value: op.condition.value },
          });
          break;
        }
        const a = op.qubits[0]!,
          b = op.qubits[1]!;
        if (op.gate === 'h') {
          const f = frames[a]!;
          frames[a] = { x: f.z, z: f.x };
        } else if (op.gate === 's' || op.gate === 'sdg') {
          const f = frames[a]!;
          frames[a] = { x: f.x, z: xor(f.z, f.x) };
        } else if (op.gate === 'cx') {
          const c = frames[a]!,
            t = frames[b]!;
          frames[a] = { x: c.x, z: xor(c.z, t.z) };
          frames[b] = { x: xor(t.x, c.x), z: t.z };
        } else if (op.gate === 'cz') {
          const c = frames[a]!,
            t = frames[b]!;
          frames[a] = { x: c.x, z: xor(c.z, t.x) };
          frames[b] = { x: t.x, z: xor(t.z, c.x) };
        } else if (op.gate === 'swap') {
          [frames[a], frames[b]] = [frames[b]!, frames[a]!];
        } else if (op.gate === 't' || op.gate === 'tdg' || op.gate === 'ccz') {
          // Diagonal non-Cliffords commute with Z-only frames. A possibly
          // nonzero X component forces explicit materialization.
          if (op.qubits.some((q) => !empty(frames[q]!.x)))
            for (const q of op.qubits) flush(op.id, q);
        }
        gates.push({ operation: op.id, gate: op.gate, qubits: [...op.qubits] });
        break;
      }
      case 'measure': {
        available(op.qubit);
        occupy(op.qubit);
        if (
          !op.rawBit ||
          !op.logicalBit ||
          op.rawBit === op.logicalBit ||
          aliases.has(op.rawBit) ||
          aliases.has(op.logicalBit) ||
          !int(op.latency, 0, 1_000_000)
        )
          throw new RangeError('Invalid or duplicate frame measurement bit');
        const f = frames[op.qubit]!,
          basis: unknown = op.basis;
        if (basis !== 'X' && basis !== 'Y' && basis !== 'Z')
          throw new RangeError('Invalid Pauli measurement basis');
        const flip = basis === 'Z' ? f.x : basis === 'X' ? f.z : xor(f.x, f.z);
        const readyCycle = cycle + op.latency,
          raw: AffineParity = { constant: 0, bits: [op.rawBit] };
        const corrected = xor(raw, flip);
        aliases.set(op.rawBit, { parity: raw, ready: readyCycle });
        aliases.set(op.logicalBit, { parity: corrected, ready: readyCycle });
        measurements.push({
          operation: op.id,
          rawBit: op.rawBit,
          logicalBit: op.logicalBit,
          flip,
          expression: corrected,
          readyCycle,
        });
        frames[op.qubit] = clear();
        active[op.qubit] = false;
        break;
      }
      case 'reset': {
        if (!int(op.qubit, 0, n - 1)) throw new RangeError('Invalid reset qubit');
        occupy(op.qubit);
        frames[op.qubit] = clear();
        active[op.qubit] = true;
        break;
      }
    }
  }
  return {
    physicalCorrections,
    measurements,
    gates,
    finalFrames: frames.flatMap((frame, q) => (active[q] ? [{ qubit: q, ...frame }] : [])),
    parityWork: work,
    scope: 'affine-pauli-frame-semantic-ledger-not-physical-cycle-packing' as const,
  };
}
