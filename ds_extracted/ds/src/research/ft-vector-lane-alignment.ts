import { lowerFtVectorIsa, type FtVectorIsaRequest } from './ft-vector-isa-lowering.js';
import { verifyFtVectorIsaWitness, type FtVectorPacket } from './ft-vector-isa-witness.js';
export interface FtVectorLaneAlignmentRequest {
  readonly lowering: FtVectorIsaRequest;
  readonly witness?: readonly FtVectorPacket[];
  readonly previousCycle: number;
  readonly currentCycle: number;
  readonly identities: ReadonlyArray<{ readonly operationId: string; readonly checkId: string }>;
}
/** Exact maximum count of stable-lane repeated checks within the declared
 * current packet memberships: each check has at most one preferred lane. */
export function optimizeFtVectorLaneAlignment(input: FtVectorLaneAlignmentRequest) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.previousCycle) ||
    !Number.isSafeInteger(r.currentCycle) ||
    r.previousCycle < 0 ||
    r.currentCycle <= r.previousCycle ||
    r.identities.length > 4096
  )
    throw new RangeError('Invalid bounded vector lane alignment');
  const base = lowerFtVectorIsa(r.lowering),
    packets = r.witness ?? base.packets,
    reference = verifyFtVectorIsaWitness(r.lowering, packets);
  const scope =
    'maximum-stable-measurement-lane-count-within-fixed-declared-packet-memberships' as const;
  if (!reference.meetsDeclaredCapacity)
    return { status: 'source-capacity-refused' as const, scope, certificate: null };
  const labels = new Map<string, string>();
  for (const x of r.identities) {
    if (
      typeof x.operationId !== 'string' ||
      typeof x.checkId !== 'string' ||
      !x.checkId.trim() ||
      x.checkId.length > 256 ||
      labels.has(x.operationId)
    )
      throw new RangeError('Invalid or duplicate lane-alignment identity');
    labels.set(x.operationId, x.checkId);
  }
  const used = new Set<string>(),
    previous = new Map<string, number>(),
    current = new Set<string>();
  function read(id: string) {
    const label = labels.get(id);
    if (label === undefined || used.has(id))
      throw new RangeError('Incomplete source lane-alignment identities');
    used.add(id);
    return label;
  }
  for (const p of packets)
    if (p.opcode === 'measure' && p.cycle === r.previousCycle)
      for (const [lane, id] of p.operationIds.entries()) {
        const label = read(id);
        if (previous.has(label)) throw new RangeError('Duplicate previous stabilizer identity');
        previous.set(label, lane);
      }
  let baseline = 0,
    upper = 0,
    selected = 0;
  const witness = packets.map((p) => {
    if (p.opcode !== 'measure' || p.cycle !== r.currentCycle) return structuredClone(p);
    const entries = p.operationIds.map((id, lane) => {
      const label = read(id);
      if (current.has(label)) throw new RangeError('Duplicate current stabilizer identity');
      current.add(label);
      const prefer = previous.get(label);
      if (prefer === lane) baseline++;
      return { lane, prefer, label };
    });
    const order = Array<number>(p.laneCount).fill(-1),
      taken = new Set<number>();
    // A distinct feasible preferred lane can be occupied by exactly one
    // check. Preserve already aligned entries when they compete for it.
    for (const e of entries)
      if (e.prefer === e.lane) {
        order[e.lane] = e.lane;
        taken.add(e.lane);
      }
    for (const e of entries)
      if (e.prefer !== undefined && e.prefer < p.laneCount && order[e.prefer] === -1) {
        order[e.prefer] = e.lane;
        taken.add(e.lane);
      }
    upper += taken.size;
    const remaining = entries.filter((e) => !taken.has(e.lane));
    let j = 0;
    for (let lane = 0; lane < order.length; lane++)
      if (order[lane] === -1) order[lane] = remaining[j++]!.lane;
    for (const [lane, old] of order.entries()) if (entries[old]!.prefer === lane) selected++;
    return {
      ...structuredClone(p),
      operationIds: order.map((i) => p.operationIds[i]!),
      operandVectors: p.operandVectors.map((v) => order.map((i) => v[i]!)),
      readoutMap: order.map((i, lane) => ({ lane, classicalBit: p.readoutMap[i]!.classicalBit })),
    };
  });
  if (previous.size === 0 || current.size === 0 || used.size !== labels.size)
    throw new RangeError('Incomplete or extraneous paired lane identities');
  if (selected !== upper || selected < baseline)
    throw new Error('Stable lane alignment upper bound mismatch');
  const checked = verifyFtVectorIsaWitness(r.lowering, witness);
  if (!checked.meetsDeclaredCapacity)
    throw new Error('Lane permutation changed declared source capacity');
  return {
    status: 'certified-maximum' as const,
    scope,
    certificate: {
      sourceModelDigest: checked.sourceModelDigest,
      baselineWitnessDigest: reference.witnessDigest,
      witnessDigest: checked.witnessDigest,
      baselineAligned: baseline,
      maximumAligned: selected,
      witness,
    },
  };
}
