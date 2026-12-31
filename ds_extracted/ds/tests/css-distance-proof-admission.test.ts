import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssDistanceProofAdmission } from '../src/core/qpu/css-distance-proof-admission.js';
import { verifyCssDistanceProofAdmission } from '../src/core/qpu/css-distance-proof-admission-replay.js';
const h = ['1111000', '1100110', '1010101'];
const r = {
  qubits: 7,
  xChecks: h,
  zChecks: h,
  minimumCorrectableWeight: 1,
  cutoffX: 2,
  cutoffZ: 2,
  maximumNodesPerSector: 1000,
};
test('fault tolerant admission is explicitly scoped to the independently proven code-distance guarantee', () => {
  const p = compileCssDistanceProofAdmission(r);
  assert.equal(p.status, 'css-distance-resource-admitted');
  assert.equal(
    verifyCssDistanceProofAdmission(r, p).status,
    'verified-css-distance-resource-admitted',
  );
  assert.equal(
    compileCssDistanceProofAdmission({ ...r, minimumCorrectableWeight: 2 }).status,
    'css-distance-requirement-unproved',
  );
  assert.equal(
    compileCssDistanceProofAdmission({ ...r, maximumNodesPerSector: 0 }).status,
    'css-distance-proof-withheld',
  );
  assert.equal(
    compileCssDistanceProofAdmission({ ...r, cutoffZ: 3 }).status,
    'css-distance-proof-withheld',
  );
  assert.equal(
    verifyCssDistanceProofAdmission({ ...r, minimumCorrectableWeight: 2 }, p).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyCssDistanceProofAdmission({ ...r, maximumNodesPerSector: 1 }, p).status,
    'proof-mismatch',
  );
});

test('admission replay rejects a derived-check header outside the original declared per-sector cap', () => {
  // Steane rows below deliberately include a high-weight redundant row, so
  // the producer can derive a lighter row not yet explicitly present.
  const checks = ['1111000', '1100110', '1010101', '1001011'];
  const model = { ...r, xChecks: checks, zChecks: h, maximumDerivedCheckPairsPerSector: 8 };
  const p = compileCssDistanceProofAdmission(model);
  assert.equal(p.status, 'css-distance-resource-admitted');
  if (!p.artifact) return;
  assert.equal(
    verifyCssDistanceProofAdmission(model, p).status,
    'verified-css-distance-resource-admitted',
  );
  // Even a valid XOR header must not exceed the original work declaration.
  const a = p.artifact;
  const v = {
    ...p,
    artifact: {
      ...a,
      evidence: {
        ...a.evidence,
        x: {
          ...a.evidence.x,
          lowerProof: { ...a.evidence.x.lowerProof, derivedCheckPairs: [[0, 1] as const] },
        },
      },
    },
  };
  assert.equal(
    verifyCssDistanceProofAdmission({ ...model, maximumDerivedCheckPairsPerSector: 0 }, v).status,
    'proof-mismatch',
  );
});
