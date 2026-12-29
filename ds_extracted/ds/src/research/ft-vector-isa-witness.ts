import { createHash } from 'node:crypto';
import { lowerFtVectorIsa, type FtVectorIsaRequest } from './ft-vector-isa-lowering.js';
const isArray = (x: unknown): boolean => Array.isArray(x);
export type FtVectorPacket = ReturnType<typeof lowerFtVectorIsa>['packets'][number];
/** Independent packet-to-source replay. Alternative groupings can be
 * feasible but nonminimal; a packet digest is not an execution attestation. */
export function verifyFtVectorIsaWitness(
  input: FtVectorIsaRequest,
  witness: readonly FtVectorPacket[],
) {
  const r = structuredClone(input),
    ref = lowerFtVectorIsa(r),
    ops = new Map(r.operations.map((o) => [o.id, o]));
  if (!isArray(witness) || witness.length > ops.size)
    throw new RangeError('Invalid vector packet witness population');
  const packets: FtVectorPacket[] = structuredClone(Array.from(witness));
  const seen = new Set<string>(),
    counts = new Map<number, { packets: number; loads: number; readouts: number }>();
  let previousCycle = -1;
  for (const p of packets) {
    const raw: unknown = p;
    if (
      raw === null ||
      typeof raw !== 'object' ||
      !Number.isSafeInteger(p.cycle) ||
      p.cycle < previousCycle ||
      !Number.isSafeInteger(p.laneCount) ||
      p.laneCount < 1 ||
      p.laneCount > (p.opcode === 'measure' ? Math.min(32, ref.maxLanes) : ref.maxLanes) ||
      !Array.isArray(p.operationIds) ||
      p.operationIds.length !== p.laneCount ||
      !Array.isArray(p.operandVectors) ||
      !Array.isArray(p.readoutMap)
    )
      throw new RangeError('Invalid vector packet witness shape');
    previousCycle = p.cycle;
    for (const [lane, id] of p.operationIds.entries()) {
      const o = ops.get(id);
      if (
        o === undefined ||
        seen.has(id) ||
        o.cycle !== p.cycle ||
        o.opcode !== p.opcode ||
        (o.condition === undefined
          ? p.condition !== null
          : p.condition?.bit !== o.condition.bit || p.condition.value !== o.condition.value) ||
        p.operandVectors.length !== o.qubits.length
      )
        throw new RangeError('Vector witness source identity or grouping mismatch');
      seen.add(id);
      for (let j = 0; j < o.qubits.length; j++)
        if (
          !Array.isArray(p.operandVectors[j]) ||
          p.operandVectors[j]!.length !== p.laneCount ||
          p.operandVectors[j]![lane] !== o.qubits[j]
        )
          throw new RangeError('Vector witness operand mapping mismatch');
      if (o.opcode === 'measure') {
        const row = p.readoutMap[lane];
        if (
          p.readoutMap.length !== p.laneCount ||
          row?.lane !== lane ||
          row.classicalBit !== o.measurementBit
        )
          throw new RangeError('Vector witness readout mapping mismatch');
      } else if (p.readoutMap.length !== 0)
        throw new RangeError('Nonmeasurement vector packet produced readout');
    }
    const c = counts.get(p.cycle) ?? { packets: 0, loads: 0, readouts: 0 };
    c.packets++;
    c.loads += p.operandVectors.length;
    c.readouts += p.readoutMap.length;
    counts.set(p.cycle, c);
  }
  if (seen.size !== ops.size) throw new RangeError('Incomplete vector source replay');
  const cycles = ref.cycles.map((c) => {
    const v = counts.get(c.cycle);
    if (v === undefined || v.packets < c.minimumPacketsForFixedGroups)
      throw new Error('Vector witness contradicts fixed group lower bound');
    return {
      cycle: c.cycle,
      packets: v.packets,
      minimumPackets: c.minimumPacketsForFixedGroups,
      operandLoads: v.loads,
      readoutBits: v.readouts,
      capacityAdmitted:
        v.packets <= r.maximumPacketsPerCycle &&
        v.loads <= r.maximumOperandLoadsPerCycle &&
        v.readouts <= r.maximumReadoutBitsPerCycle,
    };
  });
  return {
    sourceModelDigest: ref.contextDigest,
    witnessDigest: createHash('sha256')
      .update(JSON.stringify({ source: ref.contextDigest, packets }))
      .digest('hex'),
    exactSourceReplay: true as const,
    minimumWithinFixedGroups: cycles.every((c) => c.packets === c.minimumPackets),
    meetsDeclaredCapacity: cycles.every((c) => c.capacityAdmitted),
    cycles,
    proofScope: 'fixed-cycle-vector-source-replay' as const,
    hardwareAdvantageClaimAllowed: false as const,
  };
}
