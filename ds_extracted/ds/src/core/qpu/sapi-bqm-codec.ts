import { createHash } from 'node:crypto';
import { BackendError } from '../../utils/errors.js';
import type { SapiQpEncodingRequest } from './sapi-qp-codec.js';
export interface SapiBqmIsingModel {
  readonly linear: readonly number[];
  readonly quadratic: SapiQpEncodingRequest['quadratic'];
  readonly offset?: number;
}
const safe = (x: number) => Number.isSafeInteger(x) && x >= 0;
const dense = (a: unknown, max: number): a is unknown[] => {
  if (!Array.isArray(a) || a.length > max) return false;
  for (let i = 0; i < a.length; i++) if (!Object.hasOwn(a, i)) return false;
  return true;
};
const record = (x: unknown): Record<string, unknown> => {
  if (typeof x !== 'object' || x === null || Array.isArray(x))
    throw new BackendError('Malformed dimensioned BQM data');
  return x as Record<string, unknown>;
};
/** DIMODBQM v2 binary file format as documented by dimod BinaryQuadraticModel
 * to_file: dense integer labels, SPIN vartype, float64 biases, int32 neighbor
 * offsets and sorted symmetric adjacency. No third-party runtime dependency.
 * MD5 is the protocol's integrity checksum, not a security signature. */
export function serializeSapiSpinBqm(model: SapiBqmIsingModel) {
  const n = model.linear.length,
    offset = model.offset ?? 0;
  if (
    !dense(model.linear, 4096) ||
    n < 1 ||
    !dense(model.quadratic, 262144) ||
    model.linear.some((x) => !Number.isFinite(x)) ||
    !Number.isFinite(offset)
  )
    throw new BackendError('Invalid bounded SPIN BQM');
  const adj: Array<Array<{ neighbor: number; coefficient: number }>> = Array.from(
    { length: n },
    () => [],
  );
  const seen = new Set<string>();
  let edges = 0;
  for (const e of model.quadratic) {
    if (
      !safe(e.left) ||
      !safe(e.right) ||
      e.left >= e.right ||
      e.right >= n ||
      !Number.isFinite(e.coefficient) ||
      seen.has(e.left + ':' + e.right)
    )
      throw new BackendError('Invalid or duplicate canonical BQM interaction');
    seen.add(e.left + ':' + e.right);
    if (e.coefficient === 0) continue;
    adj[e.left]!.push({ neighbor: e.right, coefficient: e.coefficient });
    adj[e.right]!.push({ neighbor: e.left, coefficient: e.coefficient });
    edges++;
  }
  const json = Buffer.from(
    JSON.stringify({
      dtype: 'float64',
      itype: 'int32',
      ntype: 'int32',
      shape: [n, edges],
      type: 'BinaryQuadraticModel',
      variables: false,
      vartype: 'SPIN',
    }) + '\n',
    'utf8',
  );
  const headerLength = Math.ceil((14 + json.length) / 64) * 64 - 14;
  const bytes = Buffer.alloc(14 + headerLength + 8 + 12 * n + 24 * edges);
  bytes.write('DIMODBQM', 0, 'ascii');
  bytes[8] = 2;
  bytes[9] = 0;
  bytes.writeUInt32LE(headerLength, 10);
  bytes.fill(0x20, 14, 14 + headerLength);
  json.copy(bytes, 14);
  let cursor = 14 + headerLength;
  bytes.writeDoubleLE(offset, cursor);
  cursor += 8;
  let start = 0;
  for (let i = 0; i < n; i++) {
    bytes.writeInt32LE(start, cursor);
    bytes.writeDoubleLE(model.linear[i]!, cursor + 4);
    cursor += 12;
    start += adj[i]!.length;
  }
  for (const neighbors of adj)
    for (const e of neighbors.sort((a, b) => a.neighbor - b.neighbor)) {
      bytes.writeInt32LE(e.neighbor, cursor);
      bytes.writeDoubleLE(e.coefficient, cursor + 4);
      cursor += 12;
    }
  if (cursor !== bytes.length) throw new Error('DIMODBQM length invariant failed');
  const partDigest = createHash('md5').update(bytes).digest();
  return {
    bytes,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    contentMd5: partDigest.toString('base64'),
    combineChecksum: createHash('md5').update(partDigest).digest('hex'),
    logicalVariables: n,
    nonzeroInteractions: edges,
  };
}
function readArray(value: unknown, shape: readonly number[], dataTypes: readonly string[]) {
  const a = record(value);
  if (
    a.type !== 'array' ||
    a.use_bytes !== false ||
    typeof a.data_type !== 'string' ||
    !dataTypes.includes(a.data_type) ||
    !dense(a.shape, 2) ||
    a.shape.length !== shape.length ||
    !shape.every((v, i) => a.shape instanceof Array && a.shape[i] === v) ||
    !dense(a.data, shape[0]!) ||
    a.data.length !== shape[0]
  )
    throw new BackendError('Unmatched BQM numeric array shape or encoding');
  return a.data;
}
/** Narrow, fail-closed JSON subset of dimod SampleSet schema 3.2.0. Packed
 * uint32 words use dimod's LSB-first logical-column order, unlike SAPI qp.
 * Both packed and uncompressed SPIN arrays are covered; unknown schemas,
 * bytes encodings and missing/duplicate labels are not guessed. */
export function decodeSapiSpinBqmAnswer(raw: unknown, n: number) {
  const a = record(raw),
    d = record(a.data),
    v = record(d.version);
  if (
    a.format !== 'bq' ||
    d.type !== 'SampleSet' ||
    v.sampleset_schema !== '3.2.0' ||
    d.variable_type !== 'SPIN' ||
    d.num_variables !== n ||
    !safe(n) ||
    n < 1 ||
    n > 4096 ||
    typeof d.num_rows !== 'number' ||
    !safe(d.num_rows) ||
    d.num_rows < 1 ||
    d.num_rows * n > 8_000_000 ||
    typeof d.sample_packed !== 'boolean' ||
    typeof d.sample_type !== 'string' ||
    !['int8', 'int16', 'int32', 'int64'].includes(d.sample_type)
  )
    throw new BackendError('Unsupported or invalid SPIN BQM sample schema');
  const rows = d.num_rows,
    labels = d.variable_labels;
  if (!dense(labels, n) || labels.length !== n)
    throw new BackendError('BQM variable labels do not match declared identity');
  const seen = new Set<number>(),
    order = labels.map((x) => {
      if (typeof x !== 'number' || !safe(x) || x >= n || seen.has(x))
        throw new BackendError('Missing, duplicate or unexpected BQM variable label');
      seen.add(x);
      return x;
    });
  const width = d.sample_packed ? Math.ceil(n / 32) : n;
  const data = readArray(
    d.sample_data,
    [rows, width],
    d.sample_packed ? ['uint32'] : ['int8', 'int16', 'int32', 'int64'],
  );
  const vectors = record(d.vectors);
  const energies = readArray(vectors.energy, [rows], ['float32', 'float64', 'int32', 'int64']).map(
    (x) => {
      if (typeof x !== 'number' || !Number.isFinite(x))
        throw new BackendError('Invalid BQM energy vector');
      return x;
    },
  );
  const occurrences = readArray(
    vectors.num_occurrences,
    [rows],
    ['uint32', 'uint64', 'int32', 'int64'],
  ).map((x) => {
    if (typeof x !== 'number' || !safe(x) || x < 1)
      throw new BackendError('Invalid BQM occurrence vector');
    return x;
  });
  const solutions = data.map((row) => {
    if (!dense(row, width) || row.length !== width)
      throw new BackendError('Malformed BQM sample row');
    const result = new Array<number>(n);
    if (d.sample_packed) {
      const words = row.map((x) => {
        if (typeof x !== 'number' || !safe(x) || x > 0xffffffff)
          throw new BackendError('Malformed packed BQM word');
        return x;
      });
      if (n % 32 !== 0 && words.at(-1)! >>> (n % 32) !== 0)
        throw new BackendError('Nonzero padding in packed BQM sample');
      for (let j = 0; j < n; j++)
        result[order[j]!] = ((words[Math.floor(j / 32)]! >>> (j % 32)) & 1) * 2 - 1;
    } else {
      for (let j = 0; j < n; j++) {
        const spin = row[j];
        if (spin !== 1 && spin !== -1) throw new BackendError('Malformed uncompressed SPIN sample');
        result[order[j]!] = spin;
      }
    }
    return result;
  });
  return { solutions, energies, occurrences };
}

/** Official multipart upload sizing. Expose both per-part base64 MD5 and
 * final MD5 of concatenated binary part digests. Single-part files retain
 * exactly the same checksum as the serialized-file convenience helper. */
export function planSapiBqmMultipart(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > 16 * 1024 * 1024)
    throw new BackendError('Invalid bounded SAPI BQM multipart payload');
  const partSize = 5 * 1024 * 1024,
    parts: Array<{ partNumber: number; bytes: Uint8Array; contentMd5: string }> = [];
  const checksums: Buffer[] = [];
  // Snapshot caller-owned bytes so checksum and submission payload cannot diverge.
  const snapshot = Uint8Array.from(bytes);
  for (let i = 0; i < snapshot.length; i += partSize) {
    const part = snapshot.slice(i, Math.min(i + partSize, snapshot.length)),
      digest = createHash('md5').update(part).digest();
    parts.push({
      partNumber: parts.length + 1,
      bytes: part,
      contentMd5: digest.toString('base64'),
    });
    checksums.push(digest);
  }
  return {
    size: snapshot.byteLength,
    sha256: createHash('sha256').update(snapshot).digest('hex'),
    parts,
    combineChecksum: createHash('md5').update(Buffer.concat(checksums)).digest('hex'),
  };
}
