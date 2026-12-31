import { createHash } from 'node:crypto';
import { verifyFiniteBinaryPolicyDag } from './finite-binary-policy-dag-replay.js';
import type { FiniteBinaryPolicyDagNode } from './finite-binary-policy-dag.js';
import type {
  FiniteBinaryPolicyBytecodeRequest,
  compileFiniteBinaryPolicyBytecode,
} from './finite-binary-policy-bytecode.js';
export type FiniteBinaryPolicyBytecodeReport = ReturnType<typeof compileFiniteBinaryPolicyBytecode>;
/** Independently parse every offset and record, authenticate exact node
 * identity and the original verified function, and reject trailing data. */
export function verifyFiniteBinaryPolicyBytecode(
  input: FiniteBinaryPolicyBytecodeRequest,
  claimed: FiniteBinaryPolicyBytecodeReport,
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
    if (
      !Number.isSafeInteger(r.maximumEncodedBytes) ||
      r.maximumEncodedBytes < 14 ||
      r.maximumEncodedBytes > 100000000
    )
      return mismatch('Original encoded byte cap invalid');
    const replay = verifyFiniteBinaryPolicyDag(r.policy, c.dag);
    if (!replay.certificate || JSON.stringify(replay) !== JSON.stringify(c.dagReplay))
      return mismatch('Original independently verified policy DAG differs');
    const q = replay.certificate,
      n = q.nodes.length,
      header = 14 + 4 * n;
    if (
      typeof c.programBase64 !== 'string' ||
      c.programBase64.length > 4 * Math.ceil(r.maximumEncodedBytes / 3)
    )
      return mismatch('Original bytecode base64 storage bound exceeded');
    const bytes = Buffer.from(c.programBase64, 'base64');
    if (
      bytes.toString('base64') !== c.programBase64 ||
      bytes.length < header ||
      bytes.length > r.maximumEncodedBytes ||
      bytes.toString('ascii', 0, 4) !== 'QPD1' ||
      bytes.readUInt16LE(4) !== r.policy.inputBitCount ||
      bytes.readUInt32LE(6) !== n ||
      bytes.readUInt32LE(10) !== q.root
    )
      return mismatch('Original QPD1 header or byte encoding differs');
    let offset = header;
    const nodes: FiniteBinaryPolicyDagNode[] = [];
    for (let i = 0; i < n; i++) {
      if (bytes.readUInt32LE(14 + 4 * i) !== offset || offset >= bytes.length)
        return mismatch('Original QPD1 offset table differs');
      const tag = bytes.readUInt8(offset);
      if (tag === 0) {
        nodes.push({ id: i, kind: 'terminal', action: null });
        offset++;
      } else if (tag === 1) {
        if (offset + 3 > bytes.length) return mismatch('Truncated QPD1 terminal length');
        const length = bytes.readUInt16LE(offset + 1);
        if (length === 0 || offset + 3 + length > bytes.length)
          return mismatch('Invalid QPD1 action byte length');
        const slice = bytes.subarray(offset + 3, offset + 3 + length),
          action = slice.toString('utf8');
        if (!Buffer.from(action, 'utf8').equals(slice))
          return mismatch('Invalid QPD1 UTF-8 action');
        nodes.push({ id: i, kind: 'terminal', action });
        offset += 3 + length;
      } else if (tag === 2) {
        if (offset + 11 > bytes.length) return mismatch('Truncated QPD1 branch record');
        nodes.push({
          id: i,
          kind: 'branch',
          bitIndex: bytes.readUInt16LE(offset + 1),
          zero: bytes.readUInt32LE(offset + 3),
          one: bytes.readUInt32LE(offset + 7),
        });
        offset += 11;
      } else return mismatch('Unknown QPD1 instruction tag');
    }
    if (offset !== bytes.length || JSON.stringify(nodes) !== JSON.stringify(q.nodes))
      return mismatch('Original bytecode node semantics or trailing data differs');
    const expected = {
        dag: c.dag,
        dagReplay: replay,
        format: 'QPD1-little-endian-offset-table' as const,
        programBase64: bytes.toString('base64'),
        programSha256: createHash('sha256').update(bytes).digest('hex'),
        encodedBytes: bytes.length,
        nodeCount: n,
        maximumBitTests: q.maximumBitTests,
        knownRecords: q.knownRecords,
        unknownRecords: q.unknownRecords,
        actualControllerIsaExecutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
      digest = createHash('sha256')
        .update(JSON.stringify([r, expected]))
        .digest('hex');
    if (
      !Object.is(p.status, 'compiled-finite-binary-policy-bytecode') ||
      !Object.is(p.scope, 'finite-portable-QPD1-sparse-binary-policy-lookup-bytecode') ||
      JSON.stringify(c) !== JSON.stringify({ ...expected, artifactDigest: digest })
    )
      return mismatch('Original QPD1 bytecode certificate or scope differs');
    return {
      status: 'verified-finite-binary-policy-bytecode' as const,
      certificate: {
        artifactDigest: digest,
        programBase64: expected.programBase64,
        programSha256: expected.programSha256,
        encodedBytes: bytes.length,
        nodeCount: n,
        maximumBitTests: q.maximumBitTests,
        knownRecords: q.knownRecords,
        unknownRecords: q.unknownRecords,
        actualControllerIsaExecutionEstablished: false as const,
        hardwareExecuted: false as const,
      },
    };
  } catch (error) {
    return mismatch(error instanceof Error ? error.message : String(error));
  }
}
/** Read-only portable byte-level reference interpreter, after verification.
 * Host time spent authenticating is separate from declared lookup ticks. */
export function resolveVerifiedBinaryPolicyBytecode(
  input: FiniteBinaryPolicyBytecodeRequest,
  claimed: FiniteBinaryPolicyBytecodeReport,
  record: string,
) {
  if (
    typeof record !== 'string' ||
    record.length !== input.policy.inputBitCount ||
    !/^[01]+$/.test(record)
  )
    throw new RangeError('Invalid original QPD1 input record');
  const replay = verifyFiniteBinaryPolicyBytecode(input, claimed);
  if (!replay.certificate)
    return { status: 'unverified-QPD1-program' as const, action: null, bitTests: null };
  const bytes = Buffer.from(replay.certificate.programBase64, 'base64');
  let node = bytes.readUInt32LE(10),
    bitTests = 0;
  for (;;) {
    const offset = bytes.readUInt32LE(14 + 4 * node),
      tag = bytes.readUInt8(offset);
    if (tag === 0) return { status: 'unknown-record-withheld' as const, action: null, bitTests };
    if (tag === 1) {
      const length = bytes.readUInt16LE(offset + 1);
      return {
        status: 'verified-known-policy-record' as const,
        action: bytes.toString('utf8', offset + 3, offset + 3 + length),
        bitTests,
      };
    }
    const bit = bytes.readUInt16LE(offset + 1);
    node = bytes.readUInt32LE(offset + (record[bit] === '0' ? 3 : 7));
    bitTests++;
  }
}
