import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCssSignedCliffordPreservation,
  type CssSignedCliffordPreservationRequest,
} from '../src/research/css-signed-clifford-preservation.js';
const checks = ['1111000', '1100110', '1010101'];
test('transversal H preserves Steane code; a single Z flips X stabilizer sign despite unsigned membership', () => {
  const r: CssSignedCliffordPreservationRequest = {
    qubits: 7,
    xChecks: checks,
    zChecks: checks,
    layers: [Array.from({ length: 7 }, (_, i) => ({ gate: 'h' as const, qubits: [i] }))],
    maximumWork: 100000,
  };
  assert.equal(
    certifyCssSignedCliffordPreservation(r).certificate?.codePreservationEstablished,
    true,
  );
  const bad = certifyCssSignedCliffordPreservation({
    ...r,
    layers: [[{ gate: 'z', qubits: [0] }]],
  });
  assert.equal(bad.certificate?.codePreservationEstablished, false);
  assert.ok(
    bad.certificate?.rows.some((x) => x.unsignedStabilizerMember && !x.positiveStabilizerMember),
  );
});
