import { createHash } from 'node:crypto';
import { lowerFtVectorIsa } from './ft-vector-isa-lowering.js';
import { verifyFtVectorIsaWitness, type FtVectorPacket } from './ft-vector-isa-witness.js';
import {
  evaluateFtVectorControllerSchedule,
  type FtVectorControllerRequest,
} from './ft-vector-controller-schedule.js';
import { optimizeFtVectorPacketOrder } from './ft-vector-packet-order.js';
/** Joint contiguous readout splits and within-cycle packet permutations.
 * Exact only over the declared bounded candidate family. */
export interface FtVectorJointReadoutRequest {
  readonly controller: FtVectorControllerRequest;
  readonly maxSplitLanes: number;
  readonly maxSplitCandidates: number;
  readonly maxPacketsPerCycle: number;
  readonly maxJointCandidates: number;
  readonly maxReplayWork: number;
}
const pos = (x: number) => Number.isSafeInteger(x) && x > 0;
export function optimizeFtVectorJointReadout(input: FtVectorJointReadoutRequest) {
  const r = structuredClone(input);
  if (
    !pos(r.maxSplitLanes) ||
    r.maxSplitLanes > 16 ||
    !pos(r.maxSplitCandidates) ||
    r.maxSplitCandidates > 20000 ||
    !pos(r.maxPacketsPerCycle) ||
    r.maxPacketsPerCycle > 8 ||
    !pos(r.maxJointCandidates) ||
    r.maxJointCandidates > 20000 ||
    !pos(r.maxReplayWork) ||
    r.maxReplayWork > 20000000
  )
    throw new RangeError('Invalid bounded joint readout search');
  const model = lowerFtVectorIsa(r.controller.lowering),
    source = r.controller.packetWitness ?? model.packets,
    sourceProof = verifyFtVectorIsaWitness(r.controller.lowering, source);
  let splits = 1;
  const sizes = source.map((p) => {
    if (p.opcode !== 'measure') return 1;
    if (p.laneCount > r.maxSplitLanes) throw new RangeError('Joint readout split width exceeded');
    const k = 2 ** (p.laneCount - 1);
    splits *= k;
    if (splits > r.maxSplitCandidates) throw new RangeError('Joint readout split budget exceeded');
    return k;
  });
  if (splits * (source.length + model.scalarInstructions + 1) > r.maxReplayWork)
    throw new RangeError('Joint readout split replay budget exceeded');
  function witness(ordinal: number) {
    let k = ordinal;
    const packets: FtVectorPacket[] = [];
    for (const [j, p] of source.entries()) {
      const radix = sizes[j]!,
        mask = k % radix;
      k = Math.floor(k / radix);
      if (mask === 0) {
        packets.push(p);
        continue;
      }
      let start = 0;
      for (let i = 1; i <= p.laneCount; i++)
        if (i === p.laneCount || (mask & (1 << (i - 1))) !== 0) {
          packets.push({
            ...p,
            laneCount: i - start,
            operationIds: p.operationIds.slice(start, i),
            operandVectors: p.operandVectors.map((v) => v.slice(start, i)),
            readoutMap: p.readoutMap.slice(start, i).map((v, lane) => ({ ...v, lane })),
          });
          start = i;
        }
    }
    return packets;
  }
  let totalCandidates = 0,
    totalWork = model.scalarInstructions + source.length + model.cycles.length + 1,
    capacityPruned = 0;
  const plans: Array<{ ordinal: number; count: number; work: number }> = [];
  // All candidate populations are accounted for before performing timing search.
  for (let i = 0; i < splits; i++) {
    const packets = witness(i),
      proof = verifyFtVectorIsaWitness(r.controller.lowering, packets);
    totalWork += model.scalarInstructions + packets.length + model.cycles.length + 1;
    if (totalWork > r.maxReplayWork) throw new RangeError('Joint readout preflight work exceeded');
    if (!proof.meetsDeclaredCapacity) {
      capacityPruned++;
      continue;
    }
    let count = 1;
    for (const c of proof.cycles) {
      if (c.packets > r.maxPacketsPerCycle)
        throw new RangeError('Joint readout permutation width exceeded');
      for (let j = 2; j <= c.packets; j++) count *= j;
      if (count > r.maxJointCandidates)
        throw new RangeError('Joint readout permutation candidates exceeded');
    }
    totalCandidates += count;
    const work = count * (model.scalarInstructions + packets.length + model.cycles.length + 1);
    totalWork += work;
    if (totalCandidates > r.maxJointCandidates || totalWork > r.maxReplayWork)
      throw new RangeError('Joint readout candidate or work budget exceeded');
    plans.push({ ordinal: i, count, work });
  }
  const baseline = evaluateFtVectorControllerSchedule({ ...r.controller, packetWitness: source });
  type Report = typeof baseline;
  let best: Report | null = null,
    bestWitness: FtVectorPacket[] | null = null,
    visited = 0;
  function compare(a: Report, b: Report) {
    const x = [
        BigInt(a.maximumLatenessTicks),
        BigInt(a.lateCycles),
        BigInt(a.packetCount),
        BigInt(a.finalDecoderTick),
        BigInt(a.finalHostTick),
      ],
      y = [
        BigInt(b.maximumLatenessTicks),
        BigInt(b.lateCycles),
        BigInt(b.packetCount),
        BigInt(b.finalDecoderTick),
        BigInt(b.finalHostTick),
      ];
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! < y[i]! ? -1 : 1;
    return 0;
  }
  for (const p of plans) {
    const optimized = optimizeFtVectorPacketOrder({
      controller: { ...r.controller, packetWitness: witness(p.ordinal) },
      maxCandidates: p.count,
      maxPacketsPerCycle: r.maxPacketsPerCycle,
      maxReplayWork: p.work,
    });
    visited += optimized.visited;
    if (best === null || compare(optimized.selectedTimeline, best) < 0) {
      best = optimized.selectedTimeline;
      bestWitness = optimized.bestWitness;
    }
  }
  if (visited !== totalCandidates || plans.length + capacityPruned !== splits)
    throw new Error('Incomplete joint readout population');
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    sourceDigest: sourceProof.sourceModelDigest,
    status:
      best === null
        ? ('no-capacity-admitted-grouping' as const)
        : ('optimal-declared-joint-family' as const),
    splitCandidates: splits,
    capacityPruned,
    permutationCandidates: totalCandidates,
    visited,
    replayWork: totalWork,
    baseline: {
      admitted: baseline.admitted,
      maximumLatenessTicks: baseline.maximumLatenessTicks,
      packetCount: baseline.packetCount,
    },
    selected:
      best === null
        ? null
        : {
            admitted: best.admitted,
            maximumLatenessTicks: best.maximumLatenessTicks,
            packetCount: best.packetCount,
            witnessDigest: best.witnessDigest,
          },
    selectedWitness: bestWitness,
    selectedTimeline: best,
    scope: 'bounded-contiguous-readout-split-and-permutation-family' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
