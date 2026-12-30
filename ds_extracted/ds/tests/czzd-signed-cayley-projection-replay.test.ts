import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectCzzdSignedCayleyToSU8 } from '../src/research/czzd-signed-cayley-projection.js';
import { verifyCzzdSignedCayleyProjection } from '../src/research/czzd-signed-cayley-projection-replay.js';
const approximation = Array.from({ length: 8 }, (_, i) =>
  Array.from({ length: 8 }, (_, j) => ({
    realNumerator: i === j ? '1' : '0',
    imaginaryNumerator: '0',
    denominator: '1',
  })),
);
approximation[0]![1] = { realNumerator: '1', imaginaryNumerator: '2', denominator: '10' };
test('combined linear system sign and determinant replay independently reconstructs complex signed Cayley matrix', () => {
  const r = { approximation, maxRationalBits: 1024 },
    p = projectCzzdSignedCayleyToSU8(r);
  assert.equal(
    verifyCzzdSignedCayleyProjection(r, p, 20_000).status,
    'verified-exact-signed-Cayley-projection',
  );
  assert.equal(
    verifyCzzdSignedCayleyProjection(r, p, 1).status,
    'determinant-replay-budget-exhausted',
  );
  const forged = structuredClone(p);
  forged.certificate.signs[0] = -1;
  assert.equal(verifyCzzdSignedCayleyProjection(r, forged, 20_000).status, 'proof-mismatch');
});
