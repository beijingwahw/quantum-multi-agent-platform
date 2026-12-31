import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFiniteBellPatchFrameLaw } from '../src/research/finite-bell-patch-frame-law.js';
import { verifyFiniteBellPatchFrameLaw } from '../src/research/finite-bell-patch-frame-law-replay.js';
test('independent Walsh product reconstructs all Bell and alternating finite patch frame masses', () => {
  for (const ownership of ['bell-shared', 'alternating'] as const) {
    const r = {
        width: 3,
        height: 3,
        ownership,
        bitFlip: { numerator: '1', denominator: '10' },
        maxFaultShareEvaluations: 100_000,
        maxIntegerBits: 256,
      },
      p = compileFiniteBellPatchFrameLaw(r);
    assert.equal(
      verifyFiniteBellPatchFrameLaw(r, p, 100_000).status,
      'verified-exact-finite-patch-frame-law',
    );
    assert.equal(verifyFiniteBellPatchFrameLaw(r, p, 1).status, 'walsh-replay-budget-exhausted');
    const forged = structuredClone(p);
    if (!forged.certificate) throw new Error('missing law');
    forged.certificate.leftRoughEdgeIndices[0] = 1;
    assert.equal(verifyFiniteBellPatchFrameLaw(r, forged, 100_000).status, 'proof-mismatch');
  }
});
