import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyCssSignedCliffordPreservation,
  type CssSignedCliffordPreservationRequest,
} from '../src/research/css-signed-clifford-preservation.js';
import { verifyCssSignedCliffordPreservation } from '../src/research/css-signed-clifford-preservation-replay.js';
const checks = ['1111000', '1100110', '1010101'];
test('independent word replay confirms positive preservation and sign-flipping rejection', () => {
  const r: CssSignedCliffordPreservationRequest = {
    qubits: 7,
    xChecks: checks,
    zChecks: checks,
    layers: [Array.from({ length: 7 }, (_, i) => ({ gate: 'h' as const, qubits: [i] }))],
    maximumWork: 100000,
  };
  assert.equal(
    verifyCssSignedCliffordPreservation(r, certifyCssSignedCliffordPreservation(r)).certificate
      ?.codePreservationEstablished,
    true,
  );
  const bad = { ...r, layers: [[{ gate: 'z' as const, qubits: [0] }]] },
    p = certifyCssSignedCliffordPreservation(bad);
  assert.equal(
    verifyCssSignedCliffordPreservation(bad, p).certificate?.codePreservationEstablished,
    false,
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyCssSignedCliffordPreservation(bad, {
      ...p,
      certificate: { ...p.certificate, codePreservationEstablished: true },
    }).status,
    'proof-mismatch',
  );
});
