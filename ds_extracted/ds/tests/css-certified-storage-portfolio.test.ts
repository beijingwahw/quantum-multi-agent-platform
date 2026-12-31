import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCssCertifiedStoragePortfolio } from '../src/core/qpu/css-certified-storage-portfolio.js';
import { verifyCssCertifiedStoragePortfolio } from '../src/core/qpu/css-certified-storage-portfolio-replay.js';
const h = ['1111000', '1100110', '1010101'];
const search = {
  qubits: 7,
  xChecks: h,
  zChecks: h,
  initialWeightCutoff: 7,
  maximumNodesPerSector: 1000,
  maximumRoundsPerSector: 8,
};
const r = {
  logicalQubits: 3,
  minimumCorrectableWeight: 1,
  requireExactDistance: true,
  maximumPhysicalQubits: 100,
  maximumDeclaredSearchNodes: 4000,
  candidates: [
    { id: 'larger', search, ancillaryQubitsPerBlock: 2 },
    { id: 'smaller', search, ancillaryQubitsPerBlock: 0 },
  ],
};
test('independent verified static code storage footprint selects 21 physical qubits for three encoded blocks', () => {
  const p = selectCssCertifiedStoragePortfolio(r);
  assert.equal(p.selected?.id, 'smaller');
  assert.equal(p.selected?.physicalQubits, '21');
  assert.equal(
    verifyCssCertifiedStoragePortfolio(r, p).status,
    'verified-css-certified-storage-portfolio',
  );
  assert.equal(
    selectCssCertifiedStoragePortfolio({ ...r, maximumPhysicalQubits: 20 }).status,
    'no-certified-storage-footprint-admitted',
  );
  assert.throws(
    () => selectCssCertifiedStoragePortfolio({ ...r, maximumDeclaredSearchNodes: 3999 }),
    /aggregate search cap/,
  );
  assert.equal(
    verifyCssCertifiedStoragePortfolio(r, { ...p, selected: p.admitted[1]! }).status,
    'proof-mismatch',
  );
});
