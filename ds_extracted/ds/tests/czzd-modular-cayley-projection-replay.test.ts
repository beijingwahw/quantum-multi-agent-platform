import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectCzzdModularSignedCayleyToSU8 } from '../src/research/czzd-modular-signed-cayley-projection.js';
import { verifyCzzdModularCayleyProjection } from '../src/research/czzd-modular-cayley-projection-replay.js';
const approximation = Array.from({ length: 8 }, (_, i) =>
  Array.from({ length: 8 }, (_, j) => ({
    realNumerator: i === j ? '1' : '0',
    imaginaryNumerator: '0',
    denominator: '1',
  })),
);
test('independent nearest-grid inequalities, residue reference and combined Cayley replay verify projected matrix', () => {
  const r = { approximation, fractionalGridBits: 12, maxRationalBits: 4096 },
    p = projectCzzdModularSignedCayleyToSU8(r);
  assert.equal(
    verifyCzzdModularCayleyProjection(r, p, 1_000_000, 20_000).status,
    'verified-exact-modular-Cayley-projection',
  );
  assert.equal(
    verifyCzzdModularCayleyProjection(r, p, 1, 20_000).status,
    'modular-reference-replay-withheld',
  );
  const forged = structuredClone(p);
  forged.certificate.adjustments[0]!.realDelta = '505';
  assert.equal(
    verifyCzzdModularCayleyProjection(r, forged, 1_000_000, 20_000).status,
    'proof-mismatch',
  );
});
