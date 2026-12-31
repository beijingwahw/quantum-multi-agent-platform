import { createHash } from 'node:crypto';
import {
  evaluateFtVectorControllerSchedule,
  type FtVectorControllerRequest,
} from './ft-vector-controller-schedule.js';
type CostKey =
  | 'packetIssueTicks'
  | 'operandVectorLoadTicks'
  | 'setVectorLengthTicks'
  | 'measurementLatencyTicks'
  | 'unpackPerReadoutBitTicks'
  | 'decodePerPacketTicks';
export interface FtVectorControllerEnvelopeRequest {
  readonly fixed: Omit<FtVectorControllerRequest, CostKey>;
  readonly costs: Readonly<Record<CostKey, { readonly lower: number; readonly upper: number }>>;
}
const keys: readonly CostKey[] = [
  'packetIssueTicks',
  'operandVectorLoadTicks',
  'setVectorLengthTicks',
  'measurementLatencyTicks',
  'unpackPerReadoutBitTicks',
  'decodePerPacketTicks',
];
/** Fixed source, packet witness and cadence. Max-plus timeline is monotone
 * in nonnegative service times; endpoint replay bounds all box assignments. */
export function evaluateFtVectorControllerEnvelope(input: FtVectorControllerEnvelopeRequest) {
  const r = structuredClone(input),
    lo = {} as Record<CostKey, number>,
    hi = {} as Record<CostKey, number>;
  for (const key of keys) {
    const b = r.costs[key];
    if (
      !Number.isSafeInteger(b.lower) ||
      !Number.isSafeInteger(b.upper) ||
      b.lower < 0 ||
      b.upper < b.lower ||
      (key === 'packetIssueTicks' && b.lower < 1)
    )
      throw new RangeError('Invalid vector controller service-time interval');
    lo[key] = b.lower;
    hi[key] = b.upper;
  }
  const optimistic = evaluateFtVectorControllerSchedule({ ...r.fixed, ...lo }),
    pessimistic = evaluateFtVectorControllerSchedule({ ...r.fixed, ...hi });
  if (
    optimistic.witnessDigest !== pessimistic.witnessDigest ||
    optimistic.cycleTrace.length !== pessimistic.cycleTrace.length ||
    optimistic.packetTrace.length !== pessimistic.packetTrace.length
  )
    throw new Error('Controller envelope source witness mismatch');
  const cycles = optimistic.cycleTrace.map((a, i) => {
    const b = pessimistic.cycleTrace[i]!;
    if (
      a.cycle !== b.cycle ||
      a.plannedLaunchTick !== b.plannedLaunchTick ||
      BigInt(a.actualLaunchTick) > BigInt(b.actualLaunchTick) ||
      BigInt(a.controllerReadyTick) > BigInt(b.controllerReadyTick)
    )
      throw new Error('Controller max-plus endpoint monotonicity contradicted');
    return {
      cycle: a.cycle,
      plannedLaunchTick: a.plannedLaunchTick,
      launchInterval: { lower: a.actualLaunchTick, upper: b.actualLaunchTick },
      latenessInterval: { lower: a.latenessTicks, upper: b.latenessTicks },
      allTimingAdmitted: b.meetsDeadline,
      anyTimingAdmitted: a.meetsDeadline,
    };
  });
  const packets = optimistic.packetTrace.map((a, i) => {
    const b = pessimistic.packetTrace[i]!;
    if (
      a.cycle !== b.cycle ||
      JSON.stringify(a.operationIds) !== JSON.stringify(b.operationIds) ||
      BigInt(a.hostStartTick) > BigInt(b.hostStartTick) ||
      BigInt(a.hostEndTick) > BigInt(b.hostEndTick) ||
      (a.readoutReadyTick === null) !== (b.readoutReadyTick === null) ||
      (a.readoutReadyTick !== null && BigInt(a.readoutReadyTick) > BigInt(b.readoutReadyTick!))
    )
      throw new Error('Controller packet endpoint monotonicity contradicted');
    return {
      cycle: a.cycle,
      operationIds: a.operationIds,
      hostEndInterval: { lower: a.hostEndTick, upper: b.hostEndTick },
      readoutReadyInterval:
        a.readoutReadyTick === null
          ? null
          : { lower: a.readoutReadyTick, upper: b.readoutReadyTick! },
    };
  });
  return {
    contextDigest: createHash('sha256').update(JSON.stringify(r)).digest('hex'),
    witnessDigest: optimistic.witnessDigest,
    status: pessimistic.admitted
      ? ('all-admitted' as const)
      : optimistic.admitted
        ? ('conditional' as const)
        : ('none-admitted' as const),
    optimisticAdmitted: optimistic.admitted,
    pessimisticAdmitted: pessimistic.admitted,
    cycles,
    packets,
    scope: 'declared-max-plus-service-time-box' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
