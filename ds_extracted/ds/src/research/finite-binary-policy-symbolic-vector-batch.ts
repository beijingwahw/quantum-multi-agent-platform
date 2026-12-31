import { createHash } from 'node:crypto';
import {
  compileFiniteBinaryPolicyBytecode,
  type FiniteBinaryPolicyBytecodeRequest,
} from './finite-binary-policy-bytecode.js';
import { verifyFiniteBinaryPolicyBytecode } from './finite-binary-policy-bytecode-replay.js';
import type { FiniteBinaryPolicyVectorBatchRequest } from './finite-binary-policy-vector-batch.js';
export interface FiniteBinaryPolicySymbolicVectorBatchRequest {
  readonly bytecode: FiniteBinaryPolicyBytecodeRequest;
  readonly recordMultiplicities: ReadonlyArray<{
    readonly record: string;
    readonly multiplicity: number | string;
  }>;
  readonly vectorWidth: number;
  readonly grouping: FiniteBinaryPolicyVectorBatchRequest['grouping'];
  readonly maximumCountBits: number;
  readonly maximumWork: number;
}
/** Preserve repeated record populations symbolically: one authenticated
 * path per unique word, exact BigInt visit/packet/outcome multiplicities.
 * No expanded lane payload or actual batch execution claim. */
export function compileFiniteBinaryPolicySymbolicVectorBatch(
  input: FiniteBinaryPolicySymbolicVectorBatchRequest,
) {
  const r = structuredClone(input),
    scope = 'finite-declared-QPD1-policy-symbolic-vector-record-multiplicity-model' as const,
    n = r.recordMultiplicities.length,
    bits = r.bytecode.policy.inputBitCount,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 10000) ||
    !safe(bits, 1, 1024) ||
    !safe(r.vectorWidth, 1, 256) ||
    !safe(r.maximumCountBits, 1, 256) ||
    !safe(r.maximumWork, 1, 100000000) ||
    !['same-node', 'same-bit-index-variable-node-gather'].includes(r.grouping) ||
    new Set(r.recordMultiplicities.map((x) => x.record)).size !== n ||
    r.recordMultiplicities.some(
      (x) => typeof x.record !== 'string' || x.record.length !== bits || !/^[01]+$/.test(x.record),
    )
  )
    throw new RangeError('Invalid original symbolic vector record population');
  const cap = 1n << BigInt(r.maximumCountBits),
    parse = (x: unknown) => {
      if (
        (typeof x !== 'number' && typeof x !== 'string') ||
        (typeof x === 'number' && (!Number.isSafeInteger(x) || x < 1)) ||
        (typeof x === 'string' &&
          (!/^[1-9][0-9]*$/.test(x) || x.length > Math.ceil(r.maximumCountBits / 3) + 1))
      )
        throw new RangeError('Invalid symbolic multiplicity integer');
      const v = BigInt(x);
      if (v < 1n || v >= cap)
        throw new RangeError('Symbolic multiplicity exceeds original bit cap');
      return v;
    },
    counts = r.recordMultiplicities.map((x) => parse(x.multiplicity)),
    total = counts.reduce((s, v) => s + v, 0n);
  if (total >= cap) throw new RangeError('Original total symbolic record count exceeds bit cap');
  const bytecode = compileFiniteBinaryPolicyBytecode(r.bytecode),
    bytecodeReplay = verifyFiniteBinaryPolicyBytecode(r.bytecode, bytecode);
  if (!bytecode.certificate?.dag.certificate || !bytecodeReplay.certificate)
    return {
      status: 'symbolic-vector-original-policy-bytecode-withheld' as const,
      scope,
      certificate: null,
    };
  const q = bytecode.certificate.dag.certificate,
    work =
      BigInt(n) *
      BigInt(
        Math.max(1, q.maximumBitTests) *
          (10 + Math.ceil(Math.log2(n * Math.max(1, q.maximumBitTests) + 1))) +
          bits +
          20,
      );
  if (work > BigInt(r.maximumWork))
    return { status: 'symbolic-vector-declared-work-withheld' as const, scope, certificate: null };
  const groups = new Map<string, { bitIndex: number; nodeId: number | null; visits: bigint }>(),
    outcomes: Array<{
      record: string;
      multiplicity: string;
      action: string | null;
      bitTests: number;
    }> = [];
  let scalar = 0n,
    known = 0n,
    unknown = 0n;
  for (const [i, x] of r.recordMultiplicities.entries()) {
    const count = counts[i]!;
    let at = q.root,
      bitTests = 0;
    for (;;) {
      const node = q.nodes[at]!;
      if (node.kind === 'terminal') {
        outcomes.push({
          record: x.record,
          multiplicity: String(count),
          action: node.action,
          bitTests,
        });
        if (node.action === null) unknown += count;
        else known += count;
        break;
      }
      const nodeId = r.grouping === 'same-node' ? node.id : null,
        key = node.bitIndex + ':' + String(nodeId),
        g = groups.get(key) ?? { bitIndex: node.bitIndex, nodeId, visits: 0n };
      g.visits += count;
      groups.set(key, g);
      scalar += count;
      bitTests++;
      at = x.record[node.bitIndex] === '0' ? node.zero : node.one;
    }
  }
  const width = BigInt(r.vectorWidth),
    ceil = (x: bigint) => (x + width - 1n) / width,
    ordered = [...groups.values()].sort(
      (x, y) => x.bitIndex - y.bitIndex || (x.nodeId ?? -1) - (y.nodeId ?? -1),
    ),
    groupLedger = ordered.map((g) => ({
      bitIndex: g.bitIndex,
      nodeId: g.nodeId,
      visits: String(g.visits),
      minimumPackets: String(ceil(g.visits)),
    })),
    packets = ordered.reduce((s, g) => s + ceil(g.visits), 0n);
  const certificate = {
    bytecode,
    bytecodeReplay,
    outcomes,
    groupLedger,
    totalRecords: String(total),
    knownRecords: String(known),
    unknownRecords: String(unknown),
    scalarBitTests: String(scalar),
    vectorPackets: String(packets),
    unusedVectorLanes: String(packets * width - scalar),
    requiredWork: String(work),
    minimumPacketsWithinDeclaredGroupingEstablished: true as const,
    expandedRecordPopulationMaterialized: false as const,
    actualVectorHardwareAccelerationEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-binary-policy-symbolic-vector-batch' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
