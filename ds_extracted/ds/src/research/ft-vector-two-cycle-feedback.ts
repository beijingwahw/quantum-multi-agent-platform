import { lowerFtVectorIsa } from './ft-vector-isa-lowering.js';
import {
  evaluateFtVectorControllerSchedule,
  type FtVectorControllerRequest,
} from './ft-vector-controller-schedule.js';
import { packFtReadoutDeadlines } from './ft-readout-deadline-packing.js';
import type { FtVectorPacket } from './ft-vector-isa-witness.js';

/** Scalable exact on-time packet-count optimizer for a narrowly declared
 * two-cycle vector feedback model: one homogeneous unconditioned measurement
 * cycle followed by one conditionally issued nonmeasurement packet, no VL cost. */
export interface FtVectorTwoCycleFeedbackRequest {
  readonly controller: FtVectorControllerRequest;
  readonly maxStates: number;
  readonly maxWork: number;
}
const safe = (n: bigint) => {
  if (n < 0n || n > BigInt(Number.MAX_SAFE_INTEGER))
    throw new RangeError('Feedback deadline exceeds exact integer interface');
  return Number(n);
};
const max = (a: bigint, b: bigint) => (a > b ? a : b);
export function optimizeFtVectorTwoCycleFeedback(input: FtVectorTwoCycleFeedbackRequest) {
  const r = structuredClone(input),
    c = r.controller;
  if (
    !Number.isSafeInteger(r.maxStates) ||
    r.maxStates < 1 ||
    r.maxStates > 1000000 ||
    !Number.isSafeInteger(r.maxWork) ||
    r.maxWork < 1 ||
    r.maxWork > 20000000
  )
    throw new RangeError('Invalid bounded feedback search');
  const baseline = evaluateFtVectorControllerSchedule(c),
    model = lowerFtVectorIsa(c.lowering);
  const cycles = model.cycles;
  if (cycles.length !== 2 || c.setVectorLengthTicks !== 0 || c.packetWitness !== undefined)
    throw new RangeError('Unsupported two-cycle homogeneous feedback model');
  const firstCycle = cycles[0]!.cycle,
    secondCycle = cycles[1]!.cycle;
  const measures = model.packets.filter((p) => p.cycle === firstCycle);
  const second = model.packets.filter((p) => p.cycle === secondCycle);
  const feedback = second[0];
  if (
    measures.length === 0 ||
    measures.some((p) => p.opcode !== 'measure' || p.condition !== null) ||
    second.length !== 1 ||
    feedback === undefined ||
    feedback.opcode === 'measure' ||
    feedback.condition === null
  )
    throw new RangeError('Unsupported two-cycle feedback packet population');
  const first = BigInt(c.firstCycleStartTick) + BigInt(firstCycle) * BigInt(c.cyclePeriodTicks),
    next = BigInt(c.firstCycleStartTick) + BigInt(secondCycle) * BigInt(c.cyclePeriodTicks),
    lead = BigInt(c.issueLeadTicks),
    release = max(0n, first - lead),
    nextRelease = max(0n, next - lead),
    issue = BigInt(c.packetIssueTicks),
    load = BigInt(c.operandVectorLoadTicks),
    prep = issue + load,
    dependentPrep = issue + BigInt(feedback.operandVectors.length) * load,
    readoutRelease = first + BigInt(c.measurementLatencyTicks);
  const maxLanes = Math.min(model.maxLanes, 32);
  const byId = new Map(c.lowering.operations.map((o) => [o.id, o]));
  const ids = measures.flatMap((p) => p.operationIds);
  if (ids.length > 4096) throw new RangeError('Feedback readout population exceeds bounded DP');
  const capacity = BigInt(
      Math.min(
        c.lowering.maximumPacketsPerCycle,
        c.lowering.maximumOperandLoadsPerCycle,
        ids.length,
      ),
    ),
    hostBound = (first - release) / prep,
    packetCap = safe(capacity < hostBound ? capacity : hostBound),
    criticalDeadline = next - dependentPrep;
  const otherDeadline =
    readoutRelease +
    BigInt(ids.length) * (BigInt(c.unpackPerReadoutBitTicks) + BigInt(c.decodePerPacketTicks));
  const fixedFeasible =
    nextRelease + dependentPrep <= next &&
    first + dependentPrep <= next &&
    ids.length <= c.lowering.maximumReadoutBitsPerCycle &&
    c.lowering.maximumPacketsPerCycle >= 1 &&
    feedback.operandVectors.length <= c.lowering.maximumOperandLoadsPerCycle &&
    criticalDeadline >= 0n;
  const packed = fixedFeasible
    ? packFtReadoutDeadlines({
        contextId: model.contextDigest,
        releaseTick: safe(readoutRelease),
        unpackPerBitTicks: c.unpackPerReadoutBitTicks,
        decodePerPacketTicks: c.decodePerPacketTicks,
        maxLanes,
        maxPackets: packetCap,
        maxStates: r.maxStates,
        maxWork: r.maxWork,
        readouts: ids.map((id) => {
          const op = byId.get(id);
          if (op?.measurementBit === undefined) throw new Error('Missing source readout');
          return {
            id,
            classicalBit: op.measurementBit,
            deadlineTick: safe(
              op.measurementBit === feedback.condition?.bit ? criticalDeadline : otherDeadline,
            ),
          };
        }),
      })
    : null;
  let selectedWitness: FtVectorPacket[] | null = null;
  let selectedTimeline: ReturnType<typeof evaluateFtVectorControllerSchedule> | null = null;
  if (packed !== null && packed.minimumPackets !== null) {
    selectedWitness = packed.packets.map((p) => ({
      ...measures[0]!,
      laneCount: p.readouts.length,
      operationIds: p.readouts.map((x) => x.id),
      operandVectors: [p.readouts.map((x) => byId.get(x.id)!.qubits[0]!)],
      readoutMap: p.readouts.map((x) => ({ lane: x.lane, classicalBit: x.classicalBit })),
    }));
    selectedWitness.push(feedback);
    selectedTimeline = evaluateFtVectorControllerSchedule({ ...c, packetWitness: selectedWitness });
    if (!selectedTimeline.admitted || selectedTimeline.packetCount !== packed.minimumPackets + 1)
      throw new Error('Exact feedback optimum failed full controller replay');
  }
  return {
    sourceDigest: model.contextDigest,
    baseline,
    status:
      selectedTimeline === null
        ? ('no-on-time-plan-in-restricted-model' as const)
        : ('minimum-on-time-packets-proved' as const),
    minimumPackets: selectedTimeline?.packetCount ?? null,
    packetCap,
    packed,
    selectedWitness,
    selectedTimeline,
    scope: 'two-cycle-homogeneous-measurement-single-feedback-packet-zero-vl-cost' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
