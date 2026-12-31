import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCssLossAwareStoragePortfolio } from '../src/core/qpu/css-loss-aware-storage-portfolio.js';
import { verifyCssLossAwareStoragePortfolio } from '../src/core/qpu/css-loss-aware-storage-portfolio-replay.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '00'), '000000011'];
const geometry = {
  qubits: 9,
  xChecks: checks,
  zChecks: checks,
  locatedErasures: [7, 8],
  maximumUnknownErrors: 1,
  maximumRegions: 21,
  maximumRankWork: 100000,
};
const proof = { loss: { geometry }, maximumDecompositionWork: 100000 };
const r = {
  logicalQubits: 2,
  maximumPhysicalSlots: 100,
  maximumDeclaredRegions: 42,
  maximumDeclaredRankWork: 200000,
  maximumDeclaredGlobalSearchNodes: 0,
  maximumDeclaredDecompositionWork: 200000,
  candidates: [
    { id: 'a', proof, ancillarySlotsPerBlock: 2 },
    { id: 'b', proof, ancillarySlotsPerBlock: 0 },
  ],
};
test('loss-aware storage portfolio ranks exact physical slot and known erasure counts only for verified geometry', () => {
  const p = selectCssLossAwareStoragePortfolio(r);
  assert.equal(p.selected?.id, 'b');
  assert.equal(p.selected?.physicalSlots, '18');
  assert.equal(p.selected?.knownErasedSlots, '4');
  assert.equal(
    verifyCssLossAwareStoragePortfolio(r, p).status,
    'verified-css-loss-aware-storage-portfolio',
  );
  assert.throws(
    () => selectCssLossAwareStoragePortfolio({ ...r, maximumDeclaredRegions: 41 }),
    /aggregate/,
  );
  assert.equal(
    verifyCssLossAwareStoragePortfolio(r, { ...p, selected: p.rows[1]! }).status,
    'proof-mismatch',
  );
});
