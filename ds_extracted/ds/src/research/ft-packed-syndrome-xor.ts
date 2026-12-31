import { createHash } from 'node:crypto';
export interface PackedReadoutRegister {
  readonly id: string;
  /** Physical measurement identity per lane; null means inactive lane. */
  readonly lanes: ReadonlyArray<string | null>;
}
export interface PackedSyndromeXorRequest {
  readonly previous: readonly PackedReadoutRegister[];
  readonly current: readonly PackedReadoutRegister[];
  /** Destination bit index, packed into 32-bit words, for each repeated measurement. */
  readonly destinations: ReadonlyArray<{ readonly measurementId: string; readonly bit: number }>;
}
const validId = (v: unknown): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= 256;
const mask32 = (1n << 32n) - 1n;
type Group = {
  previous: string;
  current: string;
  shift: number;
  mask: bigint;
  destinationWord: number;
  destinationShift: number;
  measurementIds: string[];
};
/** Exact grouping for an already declared register and destination layout.
 * Each source pair/relative lane shift/destination word shift forms one
 * maximal mask group. This is not global register allocation. */
export function compilePackedSyndromeXor(input: PackedSyndromeXorRequest) {
  const r = structuredClone(input);
  if (r.previous.length > 4096 || r.current.length > 4096 || r.destinations.length > 65536)
    throw new RangeError('Invalid bounded packed syndrome request');
  function positions(registers: readonly PackedReadoutRegister[]) {
    const ids = new Set<string>(),
      positions = new Map<string, { register: string; lane: number }>();
    for (const reg of registers) {
      if (!validId(reg.id) || ids.has(reg.id) || reg.lanes.length < 1 || reg.lanes.length > 32)
        throw new RangeError('Invalid packed readout register');
      ids.add(reg.id);
      for (const [lane, id] of reg.lanes.entries()) {
        if (id === null) continue;
        if (!validId(id) || positions.has(id))
          throw new RangeError('Duplicate or invalid measurement identity in round');
        positions.set(id, { register: reg.id, lane });
      }
    }
    return positions;
  }
  const previous = positions(r.previous),
    current = positions(r.current),
    repeated = [...current.keys()].filter((x) => previous.has(x));
  if (repeated.length !== r.destinations.length)
    throw new RangeError('Incomplete repeated measurement destination population');
  const usedBits = new Set<number>(),
    seen = new Set<string>(),
    groups = new Map<string, Group>();
  for (const d of r.destinations) {
    const a = previous.get(d.measurementId),
      b = current.get(d.measurementId);
    if (
      !a ||
      !b ||
      seen.has(d.measurementId) ||
      !Number.isSafeInteger(d.bit) ||
      d.bit < 0 ||
      d.bit >= 65536 ||
      usedBits.has(d.bit)
    )
      throw new RangeError('Invalid or colliding syndrome destination');
    seen.add(d.measurementId);
    usedBits.add(d.bit);
    const shift = b.lane - a.lane,
      destinationWord = Math.floor(d.bit / 32),
      destinationShift = (d.bit % 32) - b.lane;
    const key = JSON.stringify([a.register, b.register, shift, destinationWord, destinationShift]);
    const group: Group = groups.get(key) ?? {
      previous: a.register,
      current: b.register,
      shift,
      mask: 0n,
      destinationWord,
      destinationShift,
      measurementIds: [],
    };
    group.mask |= 1n << BigInt(b.lane);
    group.measurementIds.push(d.measurementId);
    groups.set(key, group);
  }
  const instructions = [...groups.values()].map((g) => ({
    ...g,
    measurementIds: [...g.measurementIds],
    mask: g.mask.toString(),
  }));
  const digest = createHash('sha256')
    .update(JSON.stringify([r, instructions]))
    .digest('hex');
  function execute(
    previousValues: Readonly<Record<string, string>>,
    currentValues: Readonly<Record<string, string>>,
  ) {
    function words(
      registers: readonly PackedReadoutRegister[],
      values: Readonly<Record<string, string>>,
    ) {
      if (Object.keys(values).length !== registers.length)
        throw new RangeError('Packed readout word population incomplete');
      return new Map(
        registers.map((reg) => {
          const value = Object.hasOwn(values, reg.id) ? values[reg.id] : undefined;
          if (
            typeof value !== 'string' ||
            value.length > 10 ||
            !/^(0|[1-9][0-9]*)$/.test(value) ||
            BigInt(value) > mask32
          )
            throw new RangeError('Invalid unsigned packed readout word');
          return [reg.id, BigInt(value)];
        }),
      );
    }
    const pa = words(r.previous, previousValues),
      pb = words(r.current, currentValues);
    const out = new Map<number, bigint>(),
      scalar = new Map<number, bigint>();
    const shift = (v: bigint, k: number) => (k >= 0 ? v << BigInt(k) : v >> BigInt(-k));
    for (const g of groups.values()) {
      const x = (shift(pa.get(g.previous)!, g.shift) ^ pb.get(g.current)!) & g.mask;
      const packed = shift(x, g.destinationShift),
        old = out.get(g.destinationWord) ?? 0n;
      if ((old & packed) !== 0n || packed > mask32)
        throw new Error('Packed syndrome destination invariant');
      out.set(g.destinationWord, old | packed);
    }
    for (const d of r.destinations) {
      const a = previous.get(d.measurementId)!,
        b = current.get(d.measurementId)!;
      const value =
        ((pa.get(a.register)! >> BigInt(a.lane)) ^ (pb.get(b.register)! >> BigInt(b.lane))) & 1n;
      const word = Math.floor(d.bit / 32);
      scalar.set(word, (scalar.get(word) ?? 0n) | (value << BigInt(d.bit % 32)));
    }
    if (out.size !== scalar.size || [...scalar].some(([k, v]) => out.get(k) !== v))
      throw new Error('Packed syndrome XOR differs from independent scalar replay');
    return [...out]
      .sort(([a], [b]) => a - b)
      .map(([word, value]) => ({ word, value: value.toString() }));
  }
  return {
    digest,
    instructions,
    repeatedMeasurements: repeated.length,
    groupedXorOperations: groups.size,
    scalarXorOperations: repeated.length,
    execute,
    scope:
      'exact-packed-syndrome-xor-fixed-register-and-memory-layout-not-hardware-timing' as const,
  };
}
