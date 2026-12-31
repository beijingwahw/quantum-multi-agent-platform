import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateDecoderMonarchInteger as evaluate,
  type DecoderMonarchIntegerRequest,
  type IntegerMonarchLayer,
} from '../src/research/decoder-monarch-integer.js';
const layer: IntegerMonarchLayer = {
  blockSize: 2,
  weights: [
    [5, -8],
    [1, 1],
    [-3, 2],
    [0, 1],
  ],
  biases: [0, 0, 0, 0],
  accumulatorBits: 16,
  outputRightShift: 2,
  leakyRelu: true,
};
const r: DecoderMonarchIntegerRequest = {
  contextId: 'monarch',
  input: [-128, 127, 12, -13],
  first: layer,
  permutation: [0, 2, 1, 3],
  second: { ...layer, leakyRelu: false },
  maxWork: 1000,
};
test('signed weights and negative arithmetic shifts match a separate dense numeric reference', () => {
  function ref(s: IntegerMonarchLayer, x: number[]) {
    return s.weights.map((row, i) => {
      let a = s.biases[i]!;
      for (let j = 0; j < row.length; j++)
        a += row[j]! * x[Math.floor(i / s.blockSize) * s.blockSize + j]!;
      let z = Math.floor(a / 2 ** s.outputRightShift);
      if (s.leakyRelu && z < 0) z = Math.floor(z / 8);
      return Math.max(-128, Math.min(127, z));
    });
  }
  for (let trial = 0; trial < 64; trial++) {
    const input = [0, 1, 2, 3].map((j) => ((trial * 17 + j * 71) % 256) - 128),
      a = {
        ...r,
        input,
        first: { ...layer, outputRightShift: trial % 4 },
        second: { ...layer, leakyRelu: trial % 2 === 0 },
      };
    const first = ref(a.first, input),
      second = ref(
        a.second,
        a.permutation.map((i) => first[i]!),
      ),
      actual = evaluate(a);
    assert.deepEqual(actual.output, second);
    assert.equal(actual.hardwareAccuracyOrLatencyProved, false);
  }
});
test('duplicate permutation, invalid weight and uncertifiable accumulator fail closed', () => {
  assert.throws(() => evaluate({ ...r, permutation: [0, 0, 2, 3] }), /permutation/);
  assert.throws(() => evaluate({ ...r, first: { ...layer, accumulatorBits: 8 } }), /accumulator/);
  assert.throws(
    () => evaluate({ ...r, first: { ...layer, weights: [[8, 0], ...layer.weights.slice(1)] } }),
    /weight/,
  );
});
