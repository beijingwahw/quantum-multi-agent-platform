import { createHash } from 'node:crypto';
import { lowerFtVectorIsa, type FtVectorIsaRequest } from './ft-vector-isa-lowering.js';
import { verifyFtVectorIsaWitness, type FtVectorPacket } from './ft-vector-isa-witness.js';
/** Serial host issue, separate serial readout and decoder queues, actual
 * causal readout availability. Explicit declared tick model, not gem5. */
export interface FtVectorControllerRequest {
  readonly lowering: FtVectorIsaRequest;
  /** Optional independently replayed alternative packet grouping. */
  readonly packetWitness?: readonly FtVectorPacket[];
  readonly firstCycleStartTick: number;
  readonly cyclePeriodTicks: number;
  readonly issueLeadTicks: number;
  readonly packetIssueTicks: number;
  readonly operandVectorLoadTicks: number;
  readonly setVectorLengthTicks: number;
  readonly measurementLatencyTicks: number;
  readonly unpackPerReadoutBitTicks: number;
  readonly decodePerPacketTicks: number;
}
const nonneg = (x: number) => Number.isSafeInteger(x) && x >= 0;
const pos = (x: number) => nonneg(x) && x > 0;
const max = (a: bigint, b: bigint) => (a > b ? a : b);
export function evaluateFtVectorControllerSchedule(input: FtVectorControllerRequest) {
  const r = structuredClone(input);
  if (
    !pos(r.cyclePeriodTicks) ||
    !pos(r.packetIssueTicks) ||
    ![
      r.firstCycleStartTick,
      r.issueLeadTicks,
      r.operandVectorLoadTicks,
      r.setVectorLengthTicks,
      r.measurementLatencyTicks,
      r.unpackPerReadoutBitTicks,
      r.decodePerPacketTicks,
    ].every(nonneg)
  )
    throw new RangeError('Invalid vector controller timing assumptions');
  const lowering = lowerFtVectorIsa(r.lowering),
    period = BigInt(r.cyclePeriodTicks),
    first = BigInt(r.firstCycleStartTick),
    lead = BigInt(r.issueLeadTicks),
    ready = new Map<number, bigint>();
  const allPackets = r.packetWitness ?? lowering.packets;
  const witness = verifyFtVectorIsaWitness(r.lowering, allPackets);
  let host = 0n,
    reader = 0n,
    decoder = 0n,
    priorLaunch: bigint | null = null,
    priorCycle = 0,
    length = 0,
    at = 0,
    misses = 0,
    maxLateness = 0n;
  const trace = [],
    packetTrace = [];
  for (const c of witness.cycles) {
    const target = first + BigInt(c.cycle) * period,
      release = target > lead ? target - lead : 0n;
    const packets = allPackets.slice(at, at + c.packets);
    at += c.packets;
    const prep = [];
    for (const p of packets) {
      if (p.cycle !== c.cycle) throw new Error('Packet cycle replay mismatch');
      const dependency = p.condition === null ? 0n : ready.get(p.condition.bit);
      if (dependency === undefined) throw new Error('Missing causal readout readiness');
      const start = max(max(host, release), dependency),
        setting = length === p.laneCount ? 0n : BigInt(r.setVectorLengthTicks);
      const duration =
        setting +
        BigInt(p.operandVectors.length) * BigInt(r.operandVectorLoadTicks) +
        BigInt(r.packetIssueTicks);
      host = start + duration;
      length = p.laneCount;
      prep.push({ p, start, end: host, dependency, setting });
    }
    const separation =
      priorLaunch === null ? 0n : priorLaunch + BigInt(c.cycle - priorCycle) * period;
    const launch = max(max(target, host), separation),
      lateness = launch - target;
    if (lateness > 0n) misses++;
    maxLateness = max(maxLateness, lateness);
    priorLaunch = launch;
    priorCycle = c.cycle;
    for (const x of prep) {
      let readoutReady: bigint | null = null;
      if (x.p.readoutMap.length > 0) {
        reader =
          max(reader, launch + BigInt(r.measurementLatencyTicks)) +
          BigInt(x.p.readoutMap.length) * BigInt(r.unpackPerReadoutBitTicks);
        decoder = max(decoder, reader) + BigInt(r.decodePerPacketTicks);
        readoutReady = decoder;
        for (const m of x.p.readoutMap) {
          if (ready.has(m.classicalBit)) throw new Error('Repeated readout readiness');
          ready.set(m.classicalBit, decoder);
        }
      }
      packetTrace.push({
        cycle: c.cycle,
        operationIds: x.p.operationIds,
        conditionReadyTick: x.dependency.toString(),
        hostStartTick: x.start.toString(),
        hostEndTick: x.end.toString(),
        vectorLengthSetupTicks: x.setting.toString(),
        physicalLaunchTick: launch.toString(),
        readoutReadyTick: readoutReady?.toString() ?? null,
      });
    }
    trace.push({
      cycle: c.cycle,
      plannedLaunchTick: target.toString(),
      actualLaunchTick: launch.toString(),
      latenessTicks: lateness.toString(),
      controllerReadyTick: host.toString(),
      meetsDeadline: lateness === 0n,
    });
  }
  if (at !== allPackets.length) throw new Error('Incomplete controlled packet replay');
  return {
    contextDigest: createHash('sha256')
      .update(
        JSON.stringify({
          ...r,
          lowering: undefined,
          packetWitness: undefined,
          sourceDigest: witness.sourceModelDigest,
          witnessDigest: witness.witnessDigest,
        }),
      )
      .digest('hex'),
    packetTrace,
    cycleTrace: trace,
    packetCount: allPackets.length,
    witnessDigest: witness.witnessDigest,
    minimumWithinFixedGroups: witness.minimumWithinFixedGroups,
    scalarOperationCount: lowering.scalarInstructions,
    finalHostTick: host.toString(),
    finalReadoutTick: reader.toString(),
    finalDecoderTick: decoder.toString(),
    lateCycles: misses,
    maximumLatenessTicks: maxLateness.toString(),
    meetsDeclaredTiming: misses === 0,
    meetsDeclaredCapacity: witness.meetsDeclaredCapacity,
    admitted: misses === 0 && witness.meetsDeclaredCapacity,
    scope: 'declared-serial-host-readout-decoder-timeline' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
