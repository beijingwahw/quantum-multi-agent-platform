import {
  compilePackedSyndromeXor,
  type PackedReadoutRegister,
  type PackedSyndromeXorRequest,
} from './ft-packed-syndrome-xor.js';
export interface FtSyndromeLayoutPackingRequest {
  readonly previous: readonly PackedReadoutRegister[];
  readonly current: readonly PackedReadoutRegister[];
  readonly maximumWords: number;
  readonly maxStates: number;
  readonly maxWork: number;
}
type MaskGroup = {
  ids: Array<{ id: string; lane: number }>;
  min: number;
  max: number;
  mask: bigint;
};
const shift = (v: bigint, k: number) => (k >= 0 ? v << BigInt(k) : v >> BigInt(-k));
/** Pack indivisible fixed source-register/relative-lane groups into a minimum
 * number of destination words. Other source grouping choices are outside scope. */
export function optimizeFtSyndromeLayout(input: FtSyndromeLayoutPackingRequest) {
  const r = structuredClone(input),
    safe = (v: number, lo: number, hi: number) => Number.isSafeInteger(v) && v >= lo && v <= hi;
  if (!safe(r.maximumWords, 1, 64) || !safe(r.maxStates, 1, 200000) || !safe(r.maxWork, 1, 2000000))
    throw new RangeError('Invalid bounded syndrome layout packing');
  if (
    r.previous.length > 64 ||
    r.current.length > 64 ||
    [...r.previous, ...r.current].some((reg) => reg.lanes.length > 32)
  )
    throw new RangeError('Syndrome layout exceeds bounded source population');
  const previous = new Map<string, { reg: string; lane: number }>(),
    current = new Map<string, { reg: string; lane: number }>();
  for (const [registers, positions] of [
    [r.previous, previous],
    [r.current, current],
  ] as const)
    for (const reg of registers)
      for (const [lane, id] of reg.lanes.entries())
        if (id !== null) positions.set(id, { reg: reg.id, lane });
  const repeated = [...current].filter(([id]) => previous.has(id));
  if (repeated.length > 2048 || r.previous.length > 64 || r.current.length > 64)
    throw new RangeError('Syndrome layout exceeds bounded source population');
  // Validate full source layouts and common identity population using the exact compiler.
  compilePackedSyndromeXor({
    previous: r.previous,
    current: r.current,
    destinations: repeated.map(([measurementId], bit) => ({ measurementId, bit })),
  });
  const groups = new Map<string, MaskGroup>();
  for (const [id, b] of repeated) {
    const a = previous.get(id)!,
      key = JSON.stringify([a.reg, b.reg, b.lane - a.lane]);
    const g: MaskGroup = groups.get(key) ?? { ids: [], min: b.lane, max: b.lane, mask: 0n };
    g.ids.push({ id, lane: b.lane });
    g.min = Math.min(g.min, b.lane);
    g.max = Math.max(g.max, b.lane);
    g.mask |= 1n << BigInt(b.lane);
    groups.set(key, g);
  }
  const ordered = [...groups.values()].sort(
    (a, b) => b.ids.length - a.ids.length || b.max - b.min - (a.max - a.min),
  );
  if (ordered.length > 64)
    throw new RangeError('Syndrome layout source groups exceed bounded search');
  let work = 0,
    states = 0;
  const scope = 'minimum-destination-words-without-splitting-declared-source-shift-groups' as const;
  class Exhausted extends Error {}
  try {
    const lower = Math.ceil(repeated.length / 32);
    for (let words = lower; words <= r.maximumWords; words++) {
      const occupancy = Array<bigint>(words).fill(0n),
        placements: Array<{ word: number; shift: number }> = [],
        memo = new Set<string>();
      function search(i: number): boolean {
        if (i === ordered.length) return true;
        const key = JSON.stringify([i, occupancy.map((v) => v.toString()).sort()]);
        if (memo.has(key)) return false;
        if (states === r.maxStates) throw new Exhausted();
        states++;
        const g = ordered[i]!,
          seen = new Set<bigint>();
        for (const [word, mask] of occupancy.entries()) {
          if (seen.has(mask)) continue;
          seen.add(mask);
          for (let offset = -g.min; offset <= 31 - g.max; offset++) {
            if (work === r.maxWork) throw new Exhausted();
            work++;
            const placed = shift(g.mask, offset);
            if ((placed & mask) !== 0n) continue;
            occupancy[word] = mask | placed;
            placements[i] = { word, shift: offset };
            if (search(i + 1)) return true;
            occupancy[word] = mask;
          }
        }
        memo.add(key);
        return false;
      }
      if (!search(0)) continue;
      const destinations: PackedSyndromeXorRequest['destinations'] = ordered.flatMap((g, i) =>
        g.ids.map((x) => ({
          measurementId: x.id,
          bit: 32 * placements[i]!.word + x.lane + placements[i]!.shift,
        })),
      );
      const compiled = compilePackedSyndromeXor({
        previous: r.previous,
        current: r.current,
        destinations,
      });
      if (compiled.groupedXorOperations !== ordered.length)
        throw new Error('Layout grouping changed during exact replay');
      return {
        status: 'certified-minimum' as const,
        scope,
        certificate: {
          wordCount: words,
          sourceGroups: ordered.length,
          states,
          work,
          destinations,
          compiled,
        },
      };
    }
  } catch (e) {
    if (e instanceof Exhausted)
      return { status: 'budget-exhausted' as const, scope, certificate: null };
    throw e;
  }
  return { status: 'no-layout-in-declared-word-range' as const, scope, certificate: null };
}
