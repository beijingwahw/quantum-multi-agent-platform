import { createHash } from 'node:crypto';
/** Exact fixed-release readout/decoder packet packing. With homogeneous per-bit
 * unpack and fixed per-packet decode, packet completion times are nondecreasing:
 * exchanging earlier-deadline bits into earlier completed packets is safe.
 * A bounded DP over deadline-sorted contiguous packets minimizes packet count. */
export interface FtReadoutDeadlinePackingRequest {
  readonly contextId: string;
  readonly releaseTick: number;
  readonly unpackPerBitTicks: number;
  readonly decodePerPacketTicks: number;
  readonly maxLanes: number;
  readonly maxPackets: number;
  readonly maxStates: number;
  readonly maxWork: number;
  readonly readouts: ReadonlyArray<{
    readonly id: string;
    readonly classicalBit: number;
    readonly deadlineTick: number;
  }>;
}
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => nonneg(x) && x > 0;
const isArray = (x: unknown): boolean => Array.isArray(x);
const max = (a: bigint, b: bigint) => (a > b ? a : b);
export function packFtReadoutDeadlines(r: FtReadoutDeadlinePackingRequest) {
  if (
    typeof r.contextId !== 'string' ||
    !r.contextId.trim() ||
    !nonneg(r.releaseTick) ||
    !nonneg(r.unpackPerBitTicks) ||
    !nonneg(r.decodePerPacketTicks) ||
    !pos(r.maxLanes) ||
    r.maxLanes > 32 ||
    !nonneg(r.maxPackets) ||
    r.maxPackets > 4096 ||
    !pos(r.maxStates) ||
    r.maxStates > 1000000 ||
    !pos(r.maxWork) ||
    r.maxWork > 20000000 ||
    !isArray(r.readouts) ||
    r.readouts.length > 4096
  )
    throw new RangeError('Invalid bounded readout packing request');
  const ids = new Set<string>(),
    bits = new Set<number>();
  const rows = r.readouts
    .map((x, i) => {
      const raw: unknown = x;
      if (
        raw === null ||
        typeof raw !== 'object' ||
        typeof x.id !== 'string' ||
        !x.id.trim() ||
        ids.has(x.id) ||
        !nonneg(x.classicalBit) ||
        bits.has(x.classicalBit) ||
        !nonneg(x.deadlineTick)
      )
        throw new RangeError('Invalid readout deadline identity');
      ids.add(x.id);
      bits.add(x.classicalBit);
      return { ...x, sourceIndex: i };
    })
    .sort((a, b) => a.deadlineTick - b.deadlineTick || a.sourceIndex - b.sourceIndex);
  const n = rows.length,
    release = BigInt(r.releaseTick),
    unpack = BigInt(r.unpackPerBitTicks),
    decode = BigInt(r.decodePerPacketTicks);
  interface State {
    finish: bigint;
    prevI: number;
    prevPackets: number;
  }
  const dp = Array.from({ length: n + 1 }, () => new Map<number, State>());
  dp[0]!.set(0, { finish: release, prevI: -1, prevPackets: -1 });
  let states = 1,
    work = 0;
  const charge = () => {
    if (work === r.maxWork) throw new RangeError('Readout packing work exhausted');
    work++;
  };
  for (let i = 0; i < n; i++)
    for (const [count, state] of dp[i]!) {
      if (count >= r.maxPackets) continue;
      for (let k = 1; k <= r.maxLanes && i + k <= n; k++) {
        charge();
        const reader = release + BigInt(i + k) * unpack,
          finish = max(state.finish, reader) + decode;
        if (finish > BigInt(rows[i]!.deadlineTick)) break;
        const next = dp[i + k]!,
          old = next.get(count + 1);
        if (old === undefined || finish < old.finish) {
          if (old === undefined) {
            if (states === r.maxStates) throw new RangeError('Readout packing state cap exhausted');
            states++;
          }
          next.set(count + 1, { finish, prevI: i, prevPackets: count });
        }
      }
    }
  const terminal = [...dp[n]!.entries()].sort((a, b) => a[0] - b[0])[0];
  const packets = [];
  if (terminal !== undefined) {
    let end = n,
      count = terminal[0];
    while (end !== 0) {
      const state = dp[end]!.get(count)!;
      const begin = state.prevI;
      packets.push({
        readouts: rows.slice(begin, end).map((x, lane) => ({
          id: x.id,
          classicalBit: x.classicalBit,
          lane,
          deadlineTick: String(x.deadlineTick),
        })),
        readerCompletionTick: (release + BigInt(end) * unpack).toString(),
        decoderCompletionTick: state.finish.toString(),
      });
      end = begin;
      count = state.prevPackets;
    }
    packets.reverse();
    // Independently replay every completion and per-lane deadline.
    let reader = release,
      decoder = release,
      covered = 0;
    for (const p of packets) {
      reader += BigInt(p.readouts.length) * unpack;
      decoder = max(decoder, reader) + decode;
      covered += p.readouts.length;
      if (
        p.readerCompletionTick !== reader.toString() ||
        p.decoderCompletionTick !== decoder.toString() ||
        p.readouts.some((x) => BigInt(x.deadlineTick) < decoder)
      )
        throw new Error('Readout packing witness replay failed');
    }
    if (covered !== n || packets.length !== terminal[0] || decoder !== terminal[1].finish)
      throw new Error('Incomplete readout packing witness');
  }
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    status:
      terminal === undefined
        ? ('infeasible-declared-deadlines' as const)
        : ('minimum-packets-proved' as const),
    minimumPackets: terminal?.[0] ?? null,
    packets,
    finalDecoderTick: terminal?.[1].finish.toString() ?? null,
    states,
    work,
    scope: 'homogeneous-fixed-release-readout-decoder-packing' as const,
    hostLaunchFeasibilityProved: false as const,
  };
}
