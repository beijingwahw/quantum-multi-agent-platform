import {
  compilePackedSyndromeXor,
  type PackedSyndromeXorRequest,
} from './ft-packed-syndrome-xor.js';
export interface FtSyndromeAluCostRequest {
  readonly layout: PackedSyndromeXorRequest;
  readonly ticks: {
    readonly shift: number;
    readonly xor: number;
    readonly mask: number;
    readonly combine: number;
    readonly store: number;
  };
}
type Counts = { shifts: number; xors: number; masks: number; combines: number; stores: number };
/** Charge each explicit shift, XOR, mask, combine and store in a serial
 * declared ALU model. No operand load, data dependency overlap or actual ISA
 * costs are inferred, so fewer XOR groups alone is not a timing claim. */
export function evaluateFtSyndromeAluCost(input: FtSyndromeAluCostRequest) {
  const r = structuredClone(input),
    t = r.ticks;
  if (Object.values(t).some((x) => !Number.isSafeInteger(x) || x < 0 || x > 1000000000))
    throw new RangeError('Invalid declared syndrome ALU operation costs');
  const compiled = compilePackedSyndromeXor(r.layout);
  const words = new Set(compiled.instructions.map((g) => g.destinationWord)).size;
  const grouped: Counts = {
    shifts: 0,
    xors: compiled.groupedXorOperations,
    masks: compiled.groupedXorOperations,
    combines: compiled.groupedXorOperations - words,
    stores: words,
  };
  for (const g of compiled.instructions)
    grouped.shifts += Number(g.shift !== 0) + Number(g.destinationShift !== 0);
  const previous = new Map<string, number>(),
    current = new Map<string, number>();
  for (const [registers, positions] of [
    [r.layout.previous, previous],
    [r.layout.current, current],
  ] as const)
    for (const reg of registers)
      for (const [lane, id] of reg.lanes.entries()) if (id !== null) positions.set(id, lane);
  const n = r.layout.destinations.length;
  const scalar: Counts = { shifts: 0, xors: n, masks: n, combines: n - words, stores: words };
  for (const d of r.layout.destinations) {
    const a = previous.get(d.measurementId)!,
      b = current.get(d.measurementId)!;
    scalar.shifts += Number(a !== 0) + Number(b !== 0) + Number(d.bit % 32 !== 0);
  }
  const total = (c: Counts) =>
    BigInt(c.shifts) * BigInt(t.shift) +
    BigInt(c.xors) * BigInt(t.xor) +
    BigInt(c.masks) * BigInt(t.mask) +
    BigInt(c.combines) * BigInt(t.combine) +
    BigInt(c.stores) * BigInt(t.store);
  const a = total(grouped),
    b = total(scalar);
  return {
    layoutDigest: compiled.digest,
    grouped,
    scalar,
    groupedSerialTicks: a.toString(),
    scalarSerialTicks: b.toString(),
    differenceTicks: (b - a).toString(),
    scope: 'declared-serial-alu-operation-ledger-not-measured-controller-latency' as const,
  };
}
