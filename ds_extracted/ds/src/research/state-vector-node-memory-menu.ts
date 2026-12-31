import { createHash } from 'node:crypto';
export interface StateVectorNodeMemoryMenuRequest {
  readonly qubits: number;
  readonly complexAmplitudeBytes: number;
  readonly nodeMemoryBytes: string;
  readonly reservedNodeBytes: string;
  readonly maxNodePower: number;
  /** Declared simulator threshold for local amplitudes per MPI rank. */
  readonly minimumDistributedLocalQubits: number;
  readonly distributedCommunicationBuffer: boolean;
}
/** QuEST-like one-rank-per-node accounting (arXiv:2610.39824 §II-A,
 * IV-B). Enumerate powers of two, account for state-vector plus declared
 * equal-size communication buffer and reserve. Memory feasibility and
 * simulator distribution threshold are separate; never clamp an impossible
 * memory requirement into a nominal admissible maximum allocation. */
export function certifyStateVectorNodeMemoryMenu(input: StateVectorNodeMemoryMenuRequest) {
  const r = structuredClone(input),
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
    throw new RangeError('Invalid bounded state-vector memory model');
  const memory = integer(r.nodeMemoryBytes),
    reserve = integer(r.reservedNodeBytes);
  if (memory === 0n || reserve >= memory) throw new RangeError('No usable memory per node');
  const amplitudeCount = 1n << BigInt(r.qubits),
    stateBytes = amplitudeCount * BigInt(r.complexAmplitudeBytes),
    rows = Array.from({ length: Math.min(r.qubits, r.maxNodePower) + 1 }, (_, p) => {
      const nodes = 2 ** p,
        localQubits = r.qubits - p,
        localAmplitudes = 1n << BigInt(localQubits),
        localStateBytes = localAmplitudes * BigInt(r.complexAmplitudeBytes),
        communicationBytes = p > 0 && r.distributedCommunicationBuffer ? localStateBytes : 0n,
        required = localStateBytes + communicationBytes + reserve,
        memoryFits = required <= memory,
        distributionAdmitted = p === 0 || localQubits >= r.minimumDistributedLocalQubits;
      return {
        nodes,
        localQubits,
        localAmplitudes: localAmplitudes.toString(),
        localStateBytes: localStateBytes.toString(),
        communicationBufferBytes: communicationBytes.toString(),
        requiredNodeBytes: required.toString(),
        memoryFits,
        distributionAdmitted,
        admitted: memoryFits && distributionAdmitted,
      };
    }),
    admitted = rows.filter((x) => x.admitted),
    minimum = admitted[0]?.nodes ?? null;
  return {
    status:
      minimum === null
        ? ('certified-no-admitted-state-vector-node-count' as const)
        : ('certified-state-vector-node-memory-menu' as const),
    certificate: {
      modelDigest: createHash('sha256')
        .update(JSON.stringify([r, rows]))
        .digest('hex'),
      stateAmplitudes: amplitudeCount.toString(),
      totalStateBytes: stateBytes.toString(),
      rows,
      minimumAdmittedNodes: minimum,
      maximumAdmittedNodes: admitted.at(-1)?.nodes ?? null,
      physicalMemoryProvisioned: false as const,
      simulationExecuted: false as const,
    },
  };
}
