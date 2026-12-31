import { createHash } from 'node:crypto';
import { lowerFtVectorIsa } from './ft-vector-isa-lowering.js';
import { verifyFtVectorIsaWitness, type FtVectorPacket } from './ft-vector-isa-witness.js';
import {
  evaluateFtVectorControllerSchedule,
  type FtVectorControllerRequest,
} from './ft-vector-controller-schedule.js';
/** Bounded exact permutation reference. Packet grouping and physical cycles
 * are fixed; only the issue/readout order within a disjoint cycle changes. */
export interface FtVectorPacketOrderRequest {
  readonly controller: FtVectorControllerRequest;
  readonly maxCandidates: number;
  readonly maxPacketsPerCycle: number;
  readonly maxReplayWork: number;
}
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
export function optimizeFtVectorPacketOrder(input: FtVectorPacketOrderRequest) {
  const r = structuredClone(input);
  if (
    !pos(r.maxCandidates) ||
    r.maxCandidates > 20000 ||
    !pos(r.maxPacketsPerCycle) ||
    r.maxPacketsPerCycle > 8 ||
    !pos(r.maxReplayWork) ||
    r.maxReplayWork > 20000000
  )
    throw new RangeError('Invalid bounded vector packet permutation search');
  const source = lowerFtVectorIsa(r.controller.lowering),
    packets = r.controller.packetWitness ?? source.packets;
  const sourceWitness = verifyFtVectorIsaWitness(r.controller.lowering, packets);
  const groups: FtVectorPacket[][] = [];
  let offset = 0,
    candidates = 1;
  for (const c of sourceWitness.cycles) {
    if (c.packets > r.maxPacketsPerCycle)
      throw new RangeError('Vector packet permutation width exhausted');
    let count = 1;
    for (let i = 2; i <= c.packets; i++) count *= i;
    candidates *= count;
    if (candidates > r.maxCandidates)
      throw new RangeError('Vector packet permutation candidate budget exhausted');
    groups.push(packets.slice(offset, offset + c.packets));
    offset += c.packets;
  }
  const perReplay = source.scalarInstructions + packets.length + source.cycles.length + 1;
  if (candidates * perReplay > r.maxReplayWork)
    throw new RangeError('Vector packet permutation replay work exceeded');
  type Report = ReturnType<typeof evaluateFtVectorControllerSchedule>;
  const baseline = evaluateFtVectorControllerSchedule({ ...r.controller, packetWitness: packets });
  let best: Report = baseline,
    bestWitness = Array.from(packets),
    visited = 1;
  const compare = (a: Report, b: Report) => {
    const av = [
        BigInt(a.maximumLatenessTicks),
        BigInt(a.lateCycles),
        BigInt(a.finalDecoderTick),
        BigInt(a.finalHostTick),
      ],
      bv = [
        BigInt(b.maximumLatenessTicks),
        BigInt(b.lateCycles),
        BigInt(b.finalDecoderTick),
        BigInt(b.finalHostTick),
      ];
    for (let i = 0; i < av.length; i++) if (av[i] !== bv[i]) return av[i]! < bv[i]! ? -1 : 1;
    return 0;
  };
  // Enumerate one mixed-radix product of per-cycle permutation lists.
  // Lists are bounded by the preflight candidate product.
  const banks = groups.map((group) => {
    const list: FtVectorPacket[][] = [],
      current: FtVectorPacket[] = [];
    const used = new Set<number>();
    function visit() {
      if (current.length === group.length) {
        list.push([...current]);
        return;
      }
      for (let i = 0; i < group.length; i++)
        if (!used.has(i)) {
          used.add(i);
          current.push(group[i]!);
          visit();
          current.pop();
          used.delete(i);
        }
    }
    visit();
    return list;
  });
  for (let ordinal = 1; ordinal < candidates; ordinal++) {
    let x = ordinal;
    const witness: FtVectorPacket[] = [];
    for (const bank of banks) {
      witness.push(...bank[x % bank.length]!);
      x = Math.floor(x / bank.length);
    }
    const a = evaluateFtVectorControllerSchedule({ ...r.controller, packetWitness: witness });
    visited++;
    if (compare(a, best) < 0) {
      best = a;
      bestWitness = witness;
    }
  }
  if (visited !== candidates) throw new Error('Incomplete vector packet permutation search');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    sourceModelDigest: sourceWitness.sourceModelDigest,
    criterion: 'maximum-lateness-then-late-cycles-then-decoder-then-host' as const,
    candidates,
    visited,
    replayWork: candidates * perReplay,
    baseline: {
      lateCycles: baseline.lateCycles,
      maximumLatenessTicks: baseline.maximumLatenessTicks,
      admitted: baseline.admitted,
      witnessDigest: baseline.witnessDigest,
    },
    selected: {
      lateCycles: best.lateCycles,
      maximumLatenessTicks: best.maximumLatenessTicks,
      admitted: best.admitted,
      witnessDigest: best.witnessDigest,
    },
    bestWitness,
    selectedTimeline: best,
    scope: 'fixed-packet-within-cycle-permutation-optimum' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
