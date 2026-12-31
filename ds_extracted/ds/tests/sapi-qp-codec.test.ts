import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeSapiQpIsing, decodeSapiQpIsingAnswer } from '../src/core/qpu/sapi-qp-codec.js';
test('official SAPI numeric answer example decodes mapped spins, byte padding and histogram counts', () => {
  const answer = {
    format: 'qp',
    num_variables: 5760,
    active_variables: 'HgAAAB8AAAA=',
    energies: 'AAAAAAAA8L8AAAAAAADwvw==',
    solutions: 'AMA=',
    num_occurrences: 'BgAAAAQAAAA=',
  };
  assert.deepEqual(decodeSapiQpIsingAnswer(answer, [31, 30], 5760), {
    solutions: [
      [-1, -1],
      [1, 1],
    ],
    energies: [-1, -1],
    occurrences: [6, 4],
  });
  assert.throws(() => decodeSapiQpIsingAnswer(answer, [30, 32], 5760), /Unexpected or duplicate/);
  assert.throws(
    () => decodeSapiQpIsingAnswer({ ...answer, solutions: 'AA==' }, [31, 30], 5760),
    /rows/,
  );
});
test('ordered solver topology governs packed biases and preserves inactive versus active-zero distinction', () => {
  const r = {
    topology: {
      solverName: 'test',
      graphId: 'g',
      numVariables: 9,
      orderedQubits: [6, 3, 8, 0],
      orderedCouplers: [
        [6, 3],
        [3, 8],
        [3, 0],
        [6, 0],
      ] as const,
    },
    logicalToPhysical: [3, 0, 6],
    linear: [-2, 0, 1],
    quadratic: [{ left: 0, right: 1, coefficient: 4 }],
  };
  const a = encodeSapiQpIsing(r);
  const lin = Buffer.from(a.data.lin, 'base64'),
    quad = Buffer.from(a.data.quad, 'base64');
  assert.deepEqual(
    Array.from({ length: 4 }, (_, i) => lin.readDoubleLE(i * 8)),
    [1, -2, NaN, 0],
  );
  assert.deepEqual(
    Array.from({ length: 3 }, (_, i) => quad.readDoubleLE(i * 8)),
    [0, 4, 0],
  );
  assert.throws(
    () =>
      encodeSapiQpIsing({
        ...r,
        logicalToPhysical: [3, 0, 8],
        quadratic: [{ left: 1, right: 2, coefficient: 4 }],
      }),
    /not represented/,
  );
});
test('multi-byte rows have separate padding, mapped order, finite energies and exact counts', () => {
  const n = 10,
    indices = Buffer.alloc(n * 4),
    energies = Buffer.alloc(16),
    counts = Buffer.alloc(8);
  for (let i = 0; i < n; i++) indices.writeInt32LE(n - 1 - i, i * 4);
  energies.writeDoubleLE(-2, 0);
  energies.writeDoubleLE(3, 8);
  counts.writeInt32LE(2, 0);
  counts.writeInt32LE(5, 4);
  const a = {
    format: 'qp',
    num_variables: n,
    active_variables: indices.toString('base64'),
    energies: energies.toString('base64'),
    solutions: Buffer.from([0xa5, 0x80, 0x5a, 0x40]).toString('base64'),
    num_occurrences: counts.toString('base64'),
  };
  const r = decodeSapiQpIsingAnswer(
    a,
    Array.from({ length: n }, (_, i) => i),
    n,
  );
  assert.deepEqual(r.solutions[0], [-1, 1, 1, -1, 1, -1, -1, 1, -1, 1]);
  assert.deepEqual(
    r.solutions[1],
    r.solutions[0].map((x) => -x),
  );
  assert.deepEqual(r.occurrences, [2, 5]);
  counts.writeInt32LE(-1, 0);
  assert.throws(
    () =>
      decodeSapiQpIsingAnswer(
        { ...a, num_occurrences: counts.toString('base64') },
        Array.from({ length: n }, (_, i) => i),
        n,
      ),
    /occurrence/,
  );
});
