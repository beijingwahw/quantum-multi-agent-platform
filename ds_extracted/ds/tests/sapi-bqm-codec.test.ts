import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  serializeSapiSpinBqm,
  decodeSapiSpinBqmAnswer,
  planSapiBqmMultipart,
} from '../src/core/qpu/sapi-bqm-codec.js';
import { createHash } from 'node:crypto';
const model = {
  linear: [0.5, -0.25, 0],
  quadratic: [
    { left: 0, right: 1, coefficient: -1 },
    { left: 1, right: 2, coefficient: 0.5 },
  ],
};
test('DIMODBQM v2 wire header, adjacency and protocol integrity checksums', () => {
  const a = serializeSapiSpinBqm(model),
    b = a.bytes;
  assert.equal(b.subarray(0, 8).toString(), 'DIMODBQM');
  assert.equal(b[8], 2);
  assert.equal(b[9], 0);
  const length = b.readUInt32LE(10),
    start = 14 + length;
  assert.equal(start % 64, 0);
  assert.deepEqual(JSON.parse(b.subarray(14, start).toString()), {
    dtype: 'float64',
    itype: 'int32',
    ntype: 'int32',
    shape: [3, 2],
    type: 'BinaryQuadraticModel',
    variables: false,
    vartype: 'SPIN',
  });
  assert.equal(b.length, start + 8 + 36 + 48);
  assert.equal(b.readInt32LE(start + 8 + 12), 1);
  assert.equal(b.readDoubleLE(start + 8 + 12 + 4), -0.25);
  const digest = createHash('md5').update(b).digest();
  assert.equal(a.contentMd5, digest.toString('base64'));
  assert.equal(a.combineChecksum, createHash('md5').update(digest).digest('hex'));
  assert.throws(
    () => serializeSapiSpinBqm({ ...model, quadratic: [model.quadratic[0]!, model.quadratic[0]!] }),
    /duplicate/,
  );
});
const array = (data: unknown[], shape: number[], data_type: string) => ({
  type: 'array',
  data,
  shape,
  data_type,
  use_bytes: false,
});
const sample = {
  type: 'SampleSet',
  version: { sampleset_schema: '3.2.0' },
  num_variables: 3,
  num_rows: 2,
  sample_data: array([[1], [6]], [2, 1], 'uint32'),
  sample_type: 'int8',
  sample_packed: true,
  vectors: { energy: array([-1, 3], [2], 'int64'), num_occurrences: array([3, 7], [2], 'int64') },
  variable_labels: [2, 0, 1],
  variable_type: 'SPIN',
};
test('dimod packed LSB words and declared noncanonical labels decode without fabricated spins', () => {
  const a = decodeSapiSpinBqmAnswer({ format: 'bq', data: sample }, 3);
  assert.deepEqual(a, {
    solutions: [
      [-1, -1, 1],
      [1, 1, -1],
    ],
    energies: [-1, 3],
    occurrences: [3, 7],
  });
  const b = decodeSapiSpinBqmAnswer(
    {
      format: 'bq',
      data: {
        ...sample,
        sample_packed: false,
        sample_data: array(
          [
            [1, -1, -1],
            [-1, 1, 1],
          ],
          [2, 3],
          'int8',
        ),
      },
    },
    3,
  );
  assert.deepEqual(b, a);
  assert.throws(
    () =>
      decodeSapiSpinBqmAnswer({ format: 'bq', data: { ...sample, variable_labels: [0, 0, 2] } }, 3),
    /duplicate/,
  );
  assert.throws(
    () =>
      decodeSapiSpinBqmAnswer(
        { format: 'bq', data: { ...sample, sample_data: array([[8], [6]], [2, 1], 'uint32') } },
        3,
      ),
    /padding/,
  );
  assert.throws(
    () =>
      decodeSapiSpinBqmAnswer({ format: 'bq', data: { ...sample, variable_type: 'BINARY' } }, 3),
    /schema/,
  );
});

test('multipart size and combined checksum follow official 5 MiB part boundaries', () => {
  const bytes = new Uint8Array(5 * 1024 * 1024 + 3);
  bytes[bytes.length - 1] = 17;
  const p = planSapiBqmMultipart(bytes);
  assert.deepEqual(
    p.parts.map((x) => x.bytes.length),
    [5 * 1024 * 1024, 3],
  );
  const checks = p.parts.map((x) => createHash('md5').update(x.bytes).digest());
  assert.deepEqual(
    p.parts.map((x) => x.contentMd5),
    checks.map((x) => x.toString('base64')),
  );
  assert.equal(p.combineChecksum, createHash('md5').update(Buffer.concat(checks)).digest('hex'));
  bytes[bytes.length - 1] = 0;
  assert.equal(p.parts[1]!.bytes[2], 17);
});
