import { createHash } from 'node:crypto';
import { verifyFiniteBinaryPolicyBytecode } from './finite-binary-policy-bytecode-replay.js';
import type {
  FiniteBinaryPolicyVectorBatchRequest,
  compileFiniteBinaryPolicyVectorBatch,
} from './finite-binary-policy-vector-batch.js';
export type FiniteBinaryPolicyVectorBatchReport = ReturnType<
  typeof compileFiniteBinaryPolicyVectorBatch
>;
/** Independent raw QPD1 interpretation followed by sorted original visit
 * population grouping; verifies exact lanes, packet lower bound and unknowns. */
export function verifyFiniteBinaryPolicyVectorBatch(
  input: FiniteBinaryPolicyVectorBatchRequest,
  claimed: FiniteBinaryPolicyVectorBatchReport,
) {
  const r = structuredClone(input),
    p = structuredClone(claimed),
    c = p.certificate,
    mismatch = (reason: string) => ({
      status: 'proof-mismatch' as const,
      reason,
      certificate: null,
    });
  if (!c) return { status: 'producer-withheld' as const, certificate: null };
  try {
    const n = r.records.length,
      bits = r.bytecode.policy.inputBitCount,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 10000) ||
      !safe(bits, 1, 1024) ||
      !safe(r.vectorWidth, 1, 256) ||
      !safe(r.maximumWork, 1, 100000000) ||
      !['same-node', 'same-bit-index-variable-node-gather'].includes(r.grouping) ||
      r.records.some((x) => typeof x !== 'string' || x.length !== bits || !/^[01]+$/.test(x))
    )
      return mismatch('Original declared vector batch model invalid');
    const replay = verifyFiniteBinaryPolicyBytecode(r.bytecode, c.bytecode);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.bytecodeReplay))
      return mismatch('Original independent portable bytecode differs');
    const q = replay.certificate,
      work =
        BigInt(n) *
        BigInt(
          Math.max(1, q.maximumBitTests) *
            (10 + Math.ceil(Math.log2(n * Math.max(1, q.maximumBitTests) + 1))) +
            bits +
            20,
        );
    if (work > BigInt(r.maximumWork)) return mismatch('Original vector batch work cap exceeded');
    const bytes = Buffer.from(q.programBase64, 'base64'),
      root = bytes.readUInt32LE(10),
      visits: Array<{
        bitIndex: number;
        recordIndex: number;
        nodeId: number;
        selectedBit: 0 | 1;
        targetNodeId: number;
      }> = [],
      outcomes: Array<{ recordIndex: number; action: string | null; bitTests: number }> = [];
    for (const [recordIndex, record] of r.records.entries()) {
      let at = root,
        bitTests = 0;
      for (;;) {
        const offset = bytes.readUInt32LE(14 + 4 * at),
          tag = bytes.readUInt8(offset);
        if (tag === 0) {
          outcomes.push({ recordIndex, action: null, bitTests });
          break;
        }
        if (tag === 1) {
          const size = bytes.readUInt16LE(offset + 1);
          outcomes.push({
            recordIndex,
            action: bytes.toString('utf8', offset + 3, offset + 3 + size),
            bitTests,
          });
          break;
        }
        const bitIndex = bytes.readUInt16LE(offset + 1),
          selectedBit = record[bitIndex] === '0' ? (0 as const) : (1 as const),
          targetNodeId = bytes.readUInt32LE(offset + (selectedBit === 0 ? 3 : 7));
        visits.push({ bitIndex, recordIndex, nodeId: at, selectedBit, targetNodeId });
        at = targetNodeId;
        bitTests++;
      }
    }
    const nodeKey = (id: number) => (r.grouping === 'same-node' ? id : -1);
    visits.sort(
      (a, b) =>
        a.bitIndex - b.bitIndex ||
        nodeKey(a.nodeId) - nodeKey(b.nodeId) ||
        a.recordIndex - b.recordIndex,
    );
    const packets = [],
      groupLedger = [];
    for (let start = 0; start < visits.length;) {
      const first = visits[start]!,
        nodeId = r.grouping === 'same-node' ? first.nodeId : null;
      let end = start + 1;
      while (
        end < visits.length &&
        visits[end]!.bitIndex === first.bitIndex &&
        nodeKey(visits[end]!.nodeId) === nodeKey(first.nodeId)
      )
        end++;
      const count = end - start;
      groupLedger.push({
        bitIndex: first.bitIndex,
        nodeId,
        visits: count,
        minimumPackets: Math.ceil(count / r.vectorWidth),
      });
      for (let i = start; i < end; i += r.vectorWidth) {
        const lanes = visits
          .slice(i, Math.min(i + r.vectorWidth, end))
          .map(({ recordIndex, nodeId, selectedBit, targetNodeId }) => ({
            recordIndex,
            nodeId,
            selectedBit,
            targetNodeId,
          }));
        packets.push({
          bitIndex: first.bitIndex,
          nodeIds: [...new Set(lanes.map((x) => x.nodeId))].sort((a, b) => a - b),
          lanes,
        });
      }
      start = end;
    }
    const scalarBitTests = visits.length,
      expected = {
        bytecode: c.bytecode,
        bytecodeReplay: replay,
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
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-binary-policy-vector-batch') ||
      !Object.is(p.scope, 'finite-declared-QPD1-policy-vector-batch-bit-test-packet-model') ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch(
        'Original exact portable policy vector lane population or grouping proof differs',
      );
    return {
      status: 'verified-declared-binary-policy-vector-batch' as const,
      certificate: {
        artifactDigest: digest,
        scalarBitTests,
        vectorPackets: packets.length,
        outcomes,
        minimumPacketsWithinDeclaredGroupingEstablished: true as const,
        actualVectorHardwareAccelerationEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
