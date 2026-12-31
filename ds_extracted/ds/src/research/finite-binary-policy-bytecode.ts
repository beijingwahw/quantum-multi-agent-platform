import { createHash } from 'node:crypto';
import {
  compileFiniteBinaryPolicyDag,
  type FiniteBinaryPolicyDagRequest,
} from './finite-binary-policy-dag.js';
import { verifyFiniteBinaryPolicyDag } from './finite-binary-policy-dag-replay.js';
export interface FiniteBinaryPolicyBytecodeRequest {
  readonly policy: FiniteBinaryPolicyDagRequest;
  readonly maximumEncodedBytes: number;
}
/** Portable exact sparse policy lookup bytecode. QPD1 header, input size,
 * node count/root, fixed offset table, tagged terminal/branch records.
 * This is not an actual quantum controller ISA or hardware benchmark. */
export function compileFiniteBinaryPolicyBytecode(input: FiniteBinaryPolicyBytecodeRequest) {
  const r = structuredClone(input),
    scope = 'finite-portable-QPD1-sparse-binary-policy-lookup-bytecode' as const;
  if (
    !Number.isSafeInteger(r.maximumEncodedBytes) ||
    r.maximumEncodedBytes < 14 ||
    r.maximumEncodedBytes > 100000000
  )
    throw new RangeError('Invalid finite policy encoded byte cap');
  const dag = compileFiniteBinaryPolicyDag(r.policy),
    dagReplay = verifyFiniteBinaryPolicyDag(r.policy, dag);
  if (!dagReplay.certificate || !dag.certificate)
    return { status: 'policy-bytecode-original-DAG-withheld' as const, scope, certificate: null };
  const q = dagReplay.certificate,
    n = q.nodes.length,
    header = 14 + 4 * n,
    records: Buffer[] = [];
  let bytes = header;
  for (const node of q.nodes) {
    let b: Buffer;
    if (node.kind === 'branch') {
      b = Buffer.alloc(11);
      b.writeUInt8(2, 0);
      b.writeUInt16LE(node.bitIndex, 1);
      b.writeUInt32LE(node.zero, 3);
      b.writeUInt32LE(node.one, 7);
    } else if (node.action === null) {
      b = Buffer.from([0]);
    } else {
      const data = Buffer.from(node.action, 'utf8');
      if (data.toString('utf8') !== node.action || data.length > 65535)
        throw new RangeError('Policy action cannot be exactly encoded in QPD1 UTF-8');
      b = Buffer.alloc(3 + data.length);
      b.writeUInt8(1, 0);
      b.writeUInt16LE(data.length, 1);
      data.copy(b, 3);
    }
    bytes += b.length;
    if (bytes > r.maximumEncodedBytes)
      return { status: 'policy-bytecode-storage-cap-withheld' as const, scope, certificate: null };
    records.push(b);
  }
  if (bytes > r.maximumEncodedBytes)
    return { status: 'policy-bytecode-storage-cap-withheld' as const, scope, certificate: null };
  const prefix = Buffer.alloc(header);
  prefix.write('QPD1', 0, 'ascii');
  prefix.writeUInt16LE(r.policy.inputBitCount, 4);
  prefix.writeUInt32LE(n, 6);
  prefix.writeUInt32LE(q.root, 10);
  let offset = header;
  records.forEach((record, i) => {
    prefix.writeUInt32LE(offset, 14 + 4 * i);
    offset += record.length;
  });
  const program = Buffer.concat([prefix, ...records], bytes),
    certificate = {
      dag,
      dagReplay,
      format: 'QPD1-little-endian-offset-table' as const,
      programBase64: program.toString('base64'),
      programSha256: createHash('sha256').update(program).digest('hex'),
      encodedBytes: program.length,
      nodeCount: n,
      maximumBitTests: q.maximumBitTests,
      knownRecords: q.knownRecords,
      unknownRecords: q.unknownRecords,
      actualControllerIsaExecutionEstablished: false as const,
      hardwareExecuted: false as const,
    };
  return {
    status: 'compiled-finite-binary-policy-bytecode' as const,
    scope,
    certificate: {
      ...certificate,
      artifactDigest: createHash('sha256')
        .update(JSON.stringify([r, certificate]))
        .digest('hex'),
    },
  };
}
