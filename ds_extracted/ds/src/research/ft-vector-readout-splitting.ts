import { createHash } from 'node:crypto';
import { lowerFtVectorIsa } from './ft-vector-isa-lowering.js';
import { verifyFtVectorIsaWitness, type FtVectorPacket } from './ft-vector-isa-witness.js';
import {
  evaluateFtVectorControllerSchedule,
  type FtVectorControllerRequest,
} from './ft-vector-controller-schedule.js';
/** Exact bounded contiguous readout packet splitting. A minimal instruction
 * count can hide critical feedback latency; no physical gate is changed. */
export interface FtVectorReadoutSplitRequest {
  readonly controller: FtVectorControllerRequest;
  readonly maxSplitLanes: number;
  readonly maxCandidates: number;
  readonly maxReplayWork: number;
}
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
export function optimizeFtVectorReadoutSplitting(input: FtVectorReadoutSplitRequest) {
  const r = structuredClone(input);
  if (
    !pos(r.maxSplitLanes) ||
    r.maxSplitLanes > 16 ||
    !pos(r.maxCandidates) ||
    r.maxCandidates > 20000 ||
    !pos(r.maxReplayWork) ||
    r.maxReplayWork > 20000000
  )
    throw new RangeError('Invalid bounded readout split search');
  const lower = lowerFtVectorIsa(r.controller.lowering),
    source = r.controller.packetWitness ?? lower.packets,
    witness = verifyFtVectorIsaWitness(r.controller.lowering, source);
  let candidates = 1,
    maxPackets = 0;
  const sizes = source.map((p) => {
    if (p.opcode !== 'measure') {
      maxPackets++;
      return 1;
    }
    if (p.laneCount > r.maxSplitLanes) throw new RangeError('Readout split width exhausted');
    maxPackets += p.laneCount;
    const k = 2 ** (p.laneCount - 1);
    candidates *= k;
    if (candidates > r.maxCandidates)
      throw new RangeError('Readout split candidate budget exhausted');
    return k;
  });
  const perReplay = lower.scalarInstructions + maxPackets + lower.cycles.length + 1;
  if (candidates * perReplay > r.maxReplayWork)
    throw new RangeError('Readout split replay work exceeded');
  function split(p: FtVectorPacket, mask: number): FtVectorPacket[] {
    if (p.opcode !== 'measure' || mask === 0) return [p];
    const list = [];
    let start = 0;
    for (let i = 1; i <= p.laneCount; i++)
      if (i === p.laneCount || (mask & (1 << (i - 1))) !== 0) {
        list.push({
          ...p,
          laneCount: i - start,
          operationIds: p.operationIds.slice(start, i),
          operandVectors: p.operandVectors.map((v) => v.slice(start, i)),
          readoutMap: p.readoutMap.slice(start, i).map((v, lane) => ({ ...v, lane })),
        });
        start = i;
      }
    return list;
  }
  const baseline = evaluateFtVectorControllerSchedule({ ...r.controller, packetWitness: source });
  type Report = typeof baseline;
  let best = baseline,
    bestWitness = Array.from(source),
    visited = 1,
    capacityAdmitted = baseline.meetsDeclaredCapacity ? 1 : 0;
  function compare(a: Report, b: Report) {
    if (a.meetsDeclaredCapacity !== b.meetsDeclaredCapacity)
      return a.meetsDeclaredCapacity ? -1 : 1;
    const x = [
        BigInt(a.maximumLatenessTicks),
        BigInt(a.lateCycles),
        BigInt(a.packetCount),
        BigInt(a.finalDecoderTick),
      ],
      y = [
        BigInt(b.maximumLatenessTicks),
        BigInt(b.lateCycles),
        BigInt(b.packetCount),
        BigInt(b.finalDecoderTick),
      ];
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
    return 0;
  }
  for (let ordinal = 1; ordinal < candidates; ordinal++) {
    let k = ordinal;
    const packets: FtVectorPacket[] = [];
    for (const [i, p] of source.entries()) {
      const radix = sizes[i]!,
        mask = k % radix;
      k = Math.floor(k / radix);
      packets.push(...split(p, mask));
    }
    const a = evaluateFtVectorControllerSchedule({ ...r.controller, packetWitness: packets });
    visited++;
    if (a.meetsDeclaredCapacity) capacityAdmitted++;
    if (compare(a, best) < 0) {
      best = a;
      bestWitness = packets;
    }
  }
  if (visited !== candidates) throw new Error('Incomplete readout split candidate population');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    sourceModelDigest: witness.sourceModelDigest,
    candidates,
    visited,
    capacityAdmitted,
    replayWorkUpper: candidates * perReplay,
    baseline: {
      packetCount: baseline.packetCount,
      admitted: baseline.admitted,
      maximumLatenessTicks: baseline.maximumLatenessTicks,
    },
    selected: {
      packetCount: best.packetCount,
      admitted: best.admitted,
      maximumLatenessTicks: best.maximumLatenessTicks,
      witnessDigest: best.witnessDigest,
    },
    selectedWitness: bestWitness,
    selectedTimeline: best,
    scope: 'exact-contiguous-readout-split-fixed-order' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
