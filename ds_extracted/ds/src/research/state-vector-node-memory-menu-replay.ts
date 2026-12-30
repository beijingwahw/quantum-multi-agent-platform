import { createHash } from 'node:crypto';
import type {
  certifyStateVectorNodeMemoryMenu,
  StateVectorNodeMemoryMenuRequest,
} from './state-vector-node-memory-menu.js';
export type StateVectorNodeMemoryMenuReport = ReturnType<typeof certifyStateVectorNodeMemoryMenu>;
/** Independent memory menu replay: divide the total state bytes and
 * amplitude population by each power-of-two rank count, account for
 * communication buffer/reserve separately, then reconstruct the minimum
 * and maximum admissible counts. */
export function verifyStateVectorNodeMemoryMenu(
  input: StateVectorNodeMemoryMenuRequest,
  claimed: StateVectorNodeMemoryMenuReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    safe = (x: number, l: number, h: number) => Number.isSafeInteger(x) && x >= l && x <= h,
    integer = (s: string) => {
      if (typeof s !== 'string' || s.length > 40 || !/^(0|[1-9][0-9]*)$/.test(s))
        throw new RangeError('Invalid bounded byte count');
      return BigInt(s);
    };
  if (
    !safe(r.qubits, 0, 96) ||
    !safe(r.complexAmplitudeBytes, 1, 64) ||
    !safe(r.maxNodePower, 0, 24) ||
    !safe(r.minimumDistributedLocalQubits, 0, 96) ||
    typeof r.distributedCommunicationBuffer !== 'boolean'
  )
    throw new RangeError('Invalid memory menu replay request');
  const memory = integer(r.nodeMemoryBytes),
    reserve = integer(r.reservedNodeBytes);
  if (memory === 0n || reserve >= memory) throw new RangeError('No usable node memory');
  const amps = 2n ** BigInt(r.qubits),
    total = amps * BigInt(r.complexAmplitudeBytes),
    rows = [];
  for (let nodes = 1, power = 0; power <= Math.min(r.qubits, r.maxNodePower); nodes *= 2, power++) {
    const local = amps / BigInt(nodes),
      bytes = total / BigInt(nodes),
      comm = nodes > 1 && r.distributedCommunicationBuffer ? bytes : 0n,
      required = bytes + comm + reserve,
      memoryFits = required <= memory,
      distributionAdmitted = nodes === 1 || local >= 2n ** BigInt(r.minimumDistributedLocalQubits);
    rows.push({
      nodes,
      localQubits: r.qubits - power,
      localAmplitudes: local.toString(),
      localStateBytes: bytes.toString(),
      communicationBufferBytes: comm.toString(),
      requiredNodeBytes: required.toString(),
      memoryFits,
      distributionAdmitted,
      admitted: memoryFits && distributionAdmitted,
    });
  }
  const admitted = rows.filter((x) => x.admitted),
    minimum = admitted[0]?.nodes ?? null,
    maximum = admitted.at(-1)?.nodes ?? null,
    digest = createHash('sha256')
      .update(JSON.stringify([r, rows]))
      .digest('hex'),
    c = p.certificate;
  if (
    JSON.stringify([
      c.modelDigest,
      c.stateAmplitudes,
      c.totalStateBytes,
      c.rows,
      c.minimumAdmittedNodes,
      c.maximumAdmittedNodes,
      c.physicalMemoryProvisioned,
      c.simulationExecuted,
    ]) !==
    JSON.stringify([
      digest,
      amps.toString(),
      total.toString(),
      rows,
      minimum,
      maximum,
      false,
      false,
    ])
  )
    return { status: 'proof-mismatch' as const, certificate: null };
  return {
    status: 'verified-state-vector-node-memory-menu' as const,
    certificate: {
      modelDigest: digest,
      minimumAdmittedNodes: minimum,
      maximumAdmittedNodes: maximum,
      admittedNodes: admitted.map((x) => x.nodes),
      physicalMemoryProvisioned: false as const,
    },
  };
}
