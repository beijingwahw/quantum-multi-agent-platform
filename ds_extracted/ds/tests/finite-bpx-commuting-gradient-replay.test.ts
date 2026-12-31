import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBpxCommutingGradient } from '../src/research/finite-bpx-commuting-gradient.js';
import { verifyFiniteBpxCommutingGradient } from '../src/research/finite-bpx-commuting-gradient-replay.js';
test('recursive interpolation independently verifies complete gradient and rational squared scaling in odd dimension', () => {
  const r = {
    spatialDimension: 1,
    finestLevel: 3,
    maxFineEdges: 8,
    maxEntryChecks: 88,
    maxIntegerBits: 128,
  };
  const p = certifyFiniteBpxCommutingGradient(r),
    v = verifyFiniteBpxCommutingGradient(r, p);
  assert.equal(v.status, 'verified-finite-BPX-commuting-gradient-normalization');
  assert.equal(v.certificate?.normalizationSquaredUpper, 12);
  const bad = structuredClone(p);
  bad.certificate!.levels[0]!.unscaledGradientDigest = '0';
  assert.equal(verifyFiniteBpxCommutingGradient(r, bad).status, 'proof-mismatch');
});
