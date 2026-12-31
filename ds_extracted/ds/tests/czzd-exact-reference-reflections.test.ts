import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constructCzzdExactReferenceReflections } from '../src/research/czzd-exact-reference-reflections.js';
test('exact four-reflection SU8 matrix binds both scaled reference residue embeddings', () => {
  const r = constructCzzdExactReferenceReflections(1024);
  assert.equal(r.certificate.exactSpecialUnitary, true);
  assert.equal(r.certificate.scaledPairedResiduesVerified, true);
  assert.equal(r.certificate.reflections, 4);
  assert.equal(r.certificate.matrix.length, 8);
});
