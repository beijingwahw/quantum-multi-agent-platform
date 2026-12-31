import { createHash } from 'node:crypto';
import {
  compileFiniteBinaryPolicyBytecode,
  type FiniteBinaryPolicyBytecodeRequest,
} from './finite-binary-policy-bytecode.js';
import { verifyFiniteBinaryPolicyBytecode } from './finite-binary-policy-bytecode-replay.js';
export interface FiniteBinaryPolicyVectorBatchRequest {
  readonly bytecode: FiniteBinaryPolicyBytecodeRequest;
  readonly records: readonly string[];
  readonly vectorWidth: number;
  readonly grouping: 'same-node' | 'same-bit-index-variable-node-gather';
  readonly maximumWork: number;
}
type Lane = { recordIndex: number; nodeId: number; selectedBit: 0 | 1; targetNodeId: number };
type Packet = { bitIndex: number; nodeIds: number[]; lanes: Lane[] };
/** Exact declared vector traversal of a verified sparse policy DAG.
 * Same-bit gather may combine different node IDs only when the declared
 * controller supports a per-lane node/target lookup at the same bit index. */
export function compileFiniteBinaryPolicyVectorBatch(input: FiniteBinaryPolicyVectorBatchRequest) {
  const r = structuredClone(input),
    scope = 'finite-declared-QPD1-policy-vector-batch-bit-test-packet-model' as const,
    n = r.records.length,
    bits = r.bytecode.policy.inputBitCount,
    safe = (x: number, min: number, max: number) => Number.isSafeInteger(x) && x >= min && x <= max;
  if (
    !safe(n, 1, 10000) ||
    !safe(bits, 1, 1024) ||
    !safe(r.vectorWidth, 1, 256) ||
    !safe(r.maximumWork, 1, 100000000) ||
    !['same-node', 'same-bit-index-variable-node-gather'].includes(r.grouping) ||
    r.records.some((x) => typeof x !== 'string' || x.length !== bits || !/^[01]+$/.test(x))
  )
    throw new RangeError('Invalid declared vector policy batch model');
  const bytecode = compileFiniteBinaryPolicyBytecode(r.bytecode),
    bytecodeReplay = verifyFiniteBinaryPolicyBytecode(r.bytecode, bytecode);
  if (!bytecode.certificate?.dag.certificate || !bytecodeReplay.certificate)
    return {
      status: 'policy-vector-batch-original-bytecode-withheld' as const,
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
    return { status: 'policy-vector-batch-work-withheld' as const, scope, certificate: null };
  const groups = new Map<string, { bitIndex: number; nodeId: number | null; lanes: Lane[] }>(),
    outcomes: Array<{ recordIndex: number; action: string | null; bitTests: number }> = [];
  let scalarBitTests = 0;
  for (const [recordIndex, record] of r.records.entries()) {
    let at = q.root,
      bitTests = 0;
    for (;;) {
      const node = q.nodes[at]!;
      if (node.kind === 'terminal') {
        outcomes.push({ recordIndex, action: node.action, bitTests });
        break;
      }
      const selectedBit = record[node.bitIndex] === '0' ? (0 as const) : (1 as const),
        targetNodeId = selectedBit === 0 ? node.zero : node.one,
        nodeId = r.grouping === 'same-node' ? node.id : null,
        key = String(node.bitIndex) + ':' + String(nodeId),
        group = groups.get(key) ?? { bitIndex: node.bitIndex, nodeId, lanes: [] };
      group.lanes.push({ recordIndex, nodeId: node.id, selectedBit, targetNodeId });
      groups.set(key, group);
      at = targetNodeId;
      bitTests++;
      scalarBitTests++;
    }
  }
  const order = [...groups.values()].sort(
      (x, y) => x.bitIndex - y.bitIndex || (x.nodeId ?? -1) - (y.nodeId ?? -1),
    ),
    packets: Packet[] = [],
    groupLedger = [];
  for (const g of order) {
    g.lanes.sort((x, y) => x.recordIndex - y.recordIndex);
    for (let at = 0; at < g.lanes.length; at += r.vectorWidth) {
      const lanes = g.lanes.slice(at, at + r.vectorWidth);
      packets.push({
        bitIndex: g.bitIndex,
        nodeIds: [...new Set(lanes.map((x) => x.nodeId))].sort((a, b) => a - b),
        lanes,
      });
    }
    groupLedger.push({
      bitIndex: g.bitIndex,
      nodeId: g.nodeId,
      visits: g.lanes.length,
      minimumPackets: Math.ceil(g.lanes.length / r.vectorWidth),
    });
  }
  const certificate = {
    bytecode,
    bytecodeReplay,
    packets,
    groupLedger,
    outcomes,
    scalarBitTests,
    vectorPackets: packets.length,
    unusedVectorLanes: packets.length * r.vectorWidth - scalarBitTests,
    requiredWork: String(work),
    minimumPacketsWithinDeclaredGroupingEstablished: true as const,
    actualVectorHardwareAccelerationEstablished: false as const,
    hardwareExecuted: false as const,
  };
  return {
    status: 'compiled-declared-binary-policy-vector-batch' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
