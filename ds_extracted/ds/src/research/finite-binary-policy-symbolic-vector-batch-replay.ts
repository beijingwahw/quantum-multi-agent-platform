import { createHash } from 'node:crypto';
import { verifyFiniteBinaryPolicyBytecode } from './finite-binary-policy-bytecode-replay.js';
import type {
  FiniteBinaryPolicySymbolicVectorBatchRequest,
  compileFiniteBinaryPolicySymbolicVectorBatch,
} from './finite-binary-policy-symbolic-vector-batch.js';
export type FiniteBinaryPolicySymbolicVectorBatchReport = ReturnType<
  typeof compileFiniteBinaryPolicySymbolicVectorBatch
>;
/** Independent raw bytecode interpreter aggregates each unique immutable
 * record multiplicity directly; no expansion proportional to shot count. */
export function verifyFiniteBinaryPolicySymbolicVectorBatch(
  input: FiniteBinaryPolicySymbolicVectorBatchRequest,
  claimed: FiniteBinaryPolicySymbolicVectorBatchReport,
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
    const n = r.recordMultiplicities.length,
      bits = r.bytecode.policy.inputBitCount,
      safe = (x: number, min: number, max: number) =>
        Number.isSafeInteger(x) && x >= min && x <= max;
    if (
      !safe(n, 1, 10000) ||
      !safe(bits, 1, 1024) ||
      !safe(r.vectorWidth, 1, 256) ||
      !safe(r.maximumCountBits, 1, 256) ||
      !safe(r.maximumWork, 1, 100000000) ||
      !['same-node', 'same-bit-index-variable-node-gather'].includes(r.grouping) ||
      new Set(r.recordMultiplicities.map((x) => x.record)).size !== n ||
      r.recordMultiplicities.some(
        (x) =>
          typeof x.record !== 'string' || x.record.length !== bits || !/^[01]+$/.test(x.record),
      )
    )
      return mismatch('Original symbolic vector record population invalid');
    const cap = 1n << BigInt(r.maximumCountBits),
      counts = r.recordMultiplicities.map((x) => {
        const v: unknown = x.multiplicity;
        if (typeof v === 'number') {
          if (!Number.isSafeInteger(v) || v < 1) throw new RangeError('Invalid symbolic integer');
        } else if (typeof v === 'string') {
          if (!/^[1-9][0-9]*$/.test(v) || v.length > Math.ceil(r.maximumCountBits / 3) + 1)
            throw new RangeError('Invalid symbolic integer');
        } else throw new RangeError('Invalid symbolic integer');
        const z = BigInt(v);
        if (z < 1n || z >= cap) throw new RangeError('Original symbolic count bit cap exceeded');
        return z;
      }),
      total = counts.reduce((s, v) => s + v, 0n);
    if (total >= cap) return mismatch('Original total symbolic record count bit cap exceeded');
    const replay = verifyFiniteBinaryPolicyBytecode(r.bytecode, c.bytecode);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.bytecodeReplay))
      return mismatch('Original verified portable policy bytecode differs');
    const q = replay.certificate,
      work =
        BigInt(n) *
        BigInt(
          Math.max(1, q.maximumBitTests) *
            (10 + Math.ceil(Math.log2(n * Math.max(1, q.maximumBitTests) + 1))) +
            bits +
            20,
        );
    if (work > BigInt(r.maximumWork)) return mismatch('Original symbolic vector work cap exceeded');
    const bytes = Buffer.from(q.programBase64, 'base64'),
      root = bytes.readUInt32LE(10),
      visits: Array<{ bitIndex: number; nodeId: number | null; count: bigint }> = [],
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
      let at = root,
        bitTests = 0;
      for (;;) {
        const offset = bytes.readUInt32LE(14 + 4 * at),
          tag = bytes.readUInt8(offset);
        if (tag !== 2) {
          const action =
            tag === 0
              ? null
              : bytes.toString('utf8', offset + 3, offset + 3 + bytes.readUInt16LE(offset + 1));
          outcomes.push({ record: x.record, multiplicity: String(count), action, bitTests });
          if (action === null) unknown += count;
          else known += count;
          break;
        }
        const bitIndex = bytes.readUInt16LE(offset + 1);
        visits.push({ bitIndex, nodeId: r.grouping === 'same-node' ? at : null, count });
        scalar += count;
        bitTests++;
        at = bytes.readUInt32LE(offset + (x.record[bitIndex] === '0' ? 3 : 7));
      }
    }
    visits.sort((a, b) => a.bitIndex - b.bitIndex || (a.nodeId ?? -1) - (b.nodeId ?? -1));
    const groupLedger = [];
    let packets = 0n;
    const width = BigInt(r.vectorWidth);
    for (let i = 0; i < visits.length;) {
      const first = visits[i]!;
      let count = 0n,
        j = i;
      while (
        j < visits.length &&
        visits[j]!.bitIndex === first.bitIndex &&
        visits[j]!.nodeId === first.nodeId
      ) {
        count += visits[j]!.count;
        j++;
      }
      const quotient = count / width + (count % width === 0n ? 0n : 1n);
      packets += quotient;
      groupLedger.push({
        bitIndex: first.bitIndex,
        nodeId: first.nodeId,
        visits: String(count),
        minimumPackets: String(quotient),
      });
      i = j;
    }
    const expected = {
        bytecode: c.bytecode,
        bytecodeReplay: replay,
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
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-declared-binary-policy-symbolic-vector-batch') ||
      !Object.is(
        p.scope,
        'finite-declared-QPD1-policy-symbolic-vector-record-multiplicity-model',
      ) ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original exact symbolic record multiplicity, packet count or scope differs');
    return {
      status: 'verified-declared-binary-policy-symbolic-vector-batch' as const,
      certificate: {
        artifactDigest: digest,
        totalRecords: String(total),
        knownRecords: String(known),
        unknownRecords: String(unknown),
        scalarBitTests: String(scalar),
        vectorPackets: String(packets),
        expandedRecordPopulationMaterialized: false as const,
        actualVectorHardwareAccelerationEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
