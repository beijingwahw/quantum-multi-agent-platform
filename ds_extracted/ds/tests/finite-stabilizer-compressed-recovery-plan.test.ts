import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteStabilizerCompressedRecovery } from '../src/research/finite-stabilizer-compressed-recovery-plan.js';
const shor = {
  stabilizerGenerators: [
    'ZZIIIIIII',
    'IZZIIIIII',
    'IIIZZIIII',
    'IIIIZZIII',
    'IIIIIIZZI',
    'IIIIIIIZZ',
    'XXXXXXIII',
    'IIIXXXXXX',
  ],
  logicalX: ['ZIIZIIZII'],
  logicalZ: ['XXXIIIIII'],
  correctionRadius: 1,
  maximumEnumeratedErrors: 1000,
  maximumParityRows: 8,
  maximumParityWork: 1000000,
};
test('Shor code complete one-Pauli error census compiles exact signed linear compressed checks', () => {
  const p = compileFiniteStabilizerCompressedRecovery(shor);
  assert.equal(p.status, 'certified-finite-stabilizer-compressed-recovery-plan');
  assert.ok(p.certificate && 'lookup' in p.certificate);
  assert.equal(p.certificate.enumeratedErrors, 28);
  assert.equal(
    p.certificate.lookup.reduce((a, x) => a + x.allowedErrorCount, 0),
    28,
  );
  assert.ok(p.certificate.measurements.length < 8);
  assert.equal(
    new Set(p.certificate.lookup.map((x) => x.compressedSyndrome)).size,
    p.certificate.lookup.length,
  );
  assert.equal(p.certificate.idealRecoveryForDeclaredPauliRadiusEstablished, true);
});
test('same Shor code cannot promise ideal exact correction of every double fault', () => {
  const p = compileFiniteStabilizerCompressedRecovery({ ...shor, correctionRadius: 2 });
  assert.equal(p.status, 'finite-stabilizer-correction-radius-logical-alias-withheld');
});
import { verifyFiniteStabilizerCompressedRecovery } from '../src/research/finite-stabilizer-compressed-recovery-plan-replay.js';
test('independent signed measurement and full physical Pauli enumeration verifies lookup and rejects tampering', () => {
  const p = compileFiniteStabilizerCompressedRecovery(shor);
  assert.ok(p.certificate && 'lookup' in p.certificate);
  assert.equal(
    verifyFiniteStabilizerCompressedRecovery(shor, p).status,
    'verified-finite-stabilizer-compressed-recovery-plan',
  );
  const bad = structuredClone(p);
  assert.ok(bad.certificate && 'measurements' in bad.certificate);
  bad.certificate.measurements[0]!.sign *= -1;
  assert.equal(verifyFiniteStabilizerCompressedRecovery(shor, bad).status, 'proof-mismatch');
  const r = { ...shor, correctionRadius: 2 };
  assert.equal(
    verifyFiniteStabilizerCompressedRecovery(r, compileFiniteStabilizerCompressedRecovery(r))
      .status,
    'verified-finite-stabilizer-logical-alias-withheld',
  );
});
