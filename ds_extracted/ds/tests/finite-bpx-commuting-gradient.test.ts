import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteBpxCommutingGradient } from '../src/research/finite-bpx-commuting-gradient.js';
test('exact two-dimensional two-level BPX commuting gradient and 4dL normalization certificate', () => {
  const r = {
    spatialDimension: 2,
    finestLevel: 2,
    maxFineEdges: 24,
    maxEntryChecks: 240,
    maxIntegerBits: 128,
  };
  const p = certifyFiniteBpxCommutingGradient(r);
  assert.equal(p.status, 'certified-finite-BPX-commuting-gradient-normalization');
  assert.equal(p.certificate?.fineEdges, 24);
  assert.equal(p.certificate?.multilevelColumns, 10);
  assert.equal(p.certificate?.entryChecks, 240);
  assert.equal(p.certificate?.normalizationSquaredUpper, 16);
  assert.equal(
    certifyFiniteBpxCommutingGradient({ ...r, maxEntryChecks: 239 }).status,
    'BPX-gradient-entry-budget-withheld',
  );
});
