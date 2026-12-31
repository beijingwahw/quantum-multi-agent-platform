import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundLocalCircuitSpread } from '../src/research/css-cleaning-sequence.js';
import { verifyLocalCircuitSpread } from '../src/research/local-circuit-spread-replay.js';
test('independent set relation propagation verifies both directional support cones', () => {
  const r = {
      qubits: 4,
      edges: [
        [0, 1],
        [1, 2],
        [2, 3],
      ] as const,
      layers: [
        [
          [0, 1],
          [2, 3],
        ],
        [[1, 2]],
      ],
    },
    p = boundLocalCircuitSpread(r);
  assert.equal(verifyLocalCircuitSpread(r, p).certificate?.spreadUpper, 2);
  assert.equal(verifyLocalCircuitSpread(r, { ...p, spreadUpper: 1 }).status, 'proof-mismatch');
});
