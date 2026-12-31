import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import {
  verifyCssLowerBoundProof,
  type CssSectorProofModel,
} from '../src/research/css-proof-checker.js';

const triangle: CssSectorProofModel = {
  qubits: 4,
  checks: ['1110', '1101', '1011'],
  stabilizers: [],
  weightCutoff: 2,
};

test('exact half-weight odd-check packing closes a triangle without a false equality claim', () => {
  const plain = produceCssLowerBoundProof(triangle, 100);
  const packed = produceCssLowerBoundProof(triangle, 100, { halfPacking: true });
  assert.equal(plain.status, 'proved');
  assert.equal(packed.status, 'proved');
  if (plain.status !== 'proved' || packed.status !== 'proved') return;
  assert.equal(verifyCssLowerBoundProof(triangle, packed.proof).lowerBound, 3);
  assert.ok(packed.proof.records.length < plain.proof.records.length);
  const at = packed.proof.records.findIndex((r) => r.kind === 'odd-half-packing');
  assert.ok(at >= 0);
  const altered = [...packed.proof.records];
  altered[at] = { kind: 'odd-half-packing', checks: [0, 1] };
  assert.throws(
    () => verifyCssLowerBoundProof(triangle, { ...packed.proof, records: altered }),
    /cannot close/,
  );
  altered[at] = { kind: 'odd-half-packing', checks: [0, 0, 1] };
  assert.throws(
    () => verifyCssLowerBoundProof(triangle, { ...packed.proof, records: altered }),
    /Invalid/,
  );
  const witness = produceCssLowerBoundProof({ ...triangle, weightCutoff: 3 }, 100, {
    halfPacking: true,
  });
  assert.equal(witness.status, 'witness');
});
