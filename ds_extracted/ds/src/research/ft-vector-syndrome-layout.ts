import { lowerFtVectorIsa, type FtVectorIsaRequest } from './ft-vector-isa-lowering.js';
import { verifyFtVectorIsaWitness, type FtVectorPacket } from './ft-vector-isa-witness.js';
import { optimizeFtSyndromeLayout } from './ft-syndrome-layout-packing.js';

export interface FtVectorSyndromeLayoutRequest {
  readonly lowering: FtVectorIsaRequest;
  readonly witness?: readonly FtVectorPacket[];
  readonly previousCycle: number;
  readonly currentCycle: number;
  /** Explicit semantic stabilizer/readout identity, not assumed from physical qubit reuse. */
  readonly identities: ReadonlyArray<{ readonly operationId: string; readonly checkId: string }>;
  readonly maximumWords: number;
  readonly maxStates: number;
  readonly maxWork: number;
}
/** Bind the memory layout proof to complete actual lowered measurement
 * packets and explicit semantic check labels from two declared rounds. */
export function certifyFtVectorSyndromeLayout(input: FtVectorSyndromeLayoutRequest) {
  const r = structuredClone(input);
  if (
    !Number.isSafeInteger(r.previousCycle) ||
    !Number.isSafeInteger(r.currentCycle) ||
    r.previousCycle < 0 ||
    r.currentCycle <= r.previousCycle ||
    r.identities.length > 4096
  )
    throw new RangeError('Invalid paired vector syndrome round request');
  const lowering = lowerFtVectorIsa(r.lowering),
    packets = r.witness ?? lowering.packets,
    verified = verifyFtVectorIsaWitness(r.lowering, packets);
  const scope =
    'verified-vector-source-packets-to-minimum-declared-fixed-group-syndrome-memory-layout' as const;
  if (!verified.meetsDeclaredCapacity)
    return { status: 'source-capacity-refused' as const, scope, certificate: null };
  const identities = new Map<string, string>();
  for (const row of r.identities) {
    if (
      typeof row.operationId !== 'string' ||
      typeof row.checkId !== 'string' ||
      !row.checkId.trim() ||
      row.checkId.length > 256 ||
      identities.has(row.operationId)
    )
      throw new RangeError('Invalid or duplicate vector measurement identity');
    identities.set(row.operationId, row.checkId);
  }
  const used = new Set<string>();
  const registerEvidence: Array<{
    id: string;
    cycle: number;
    classicalBits: number[];
    operationIds: string[];
    lanes: string[];
  }> = [];
  function selected(cycle: number) {
    return packets.flatMap((p, i) => {
      if (p.cycle !== cycle || p.opcode !== 'measure') return [];
      const id = 'packet:' + i,
        lanes = p.operationIds.map((op) => {
          const check = identities.get(op);
          if (check === undefined || used.has(op))
            throw new RangeError('Missing or repeated source measurement identity');
          used.add(op);
          return check;
        });
      registerEvidence.push({
        id,
        cycle,
        classicalBits: p.readoutMap.map((x) => x.classicalBit),
        operationIds: [...p.operationIds],
        lanes: [...lanes],
      });
      return [{ id, lanes }];
    });
  }
  const previous = selected(r.previousCycle),
    current = selected(r.currentCycle);
  if (previous.length === 0 || current.length === 0 || used.size !== identities.size)
    throw new RangeError('Incomplete or extraneous paired vector measurement identities');
  const layout = optimizeFtSyndromeLayout({
    previous,
    current,
    maximumWords: r.maximumWords,
    maxStates: r.maxStates,
    maxWork: r.maxWork,
  });
  if (layout.certificate === null) return { status: layout.status, scope, certificate: null };
  return {
    status: 'certified' as const,
    scope,
    certificate: {
      sourceModelDigest: verified.sourceModelDigest,
      witnessDigest: verified.witnessDigest,
      registerEvidence,
      layout: layout.certificate,
      empiricalHardwareClaimAllowed: false as const,
    },
  };
}
