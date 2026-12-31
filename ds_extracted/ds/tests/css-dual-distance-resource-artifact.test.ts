import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { compileCssDualDistanceResourceArtifact } from '../src/core/qpu/css-dual-distance-resource-artifact.js';
import { verifyCssDualDistanceResourceArtifact } from '../src/core/qpu/css-dual-distance-resource-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'];
test('dual CSS resource gate admits exact full-code guarantee from one weight-one proof plus parity', () => {
  const m = { qubits: 7, checks: h, stabilizers: h, weightCutoff: 1 };
  const p = produceCssLowerBoundProof(m, 1000),
    w = produceCssLowerBoundProof({ ...m, weightCutoff: 3 }, 1000);
  assert.equal(p.status, 'proved');
  assert.equal(w.status, 'witness');
  if (p.status !== 'proved' || w.status !== 'witness') return;
  const r = {
    evidence: {
      qubits: 7,
      xChecks: h,
      zChecks: h,
      xzDualityPermutation: [0, 1, 2, 3, 4, 5, 6],
      provedSector: 'X' as const,
      weightCutoff: 1,
      lowerProof: p.proof,
      upperWitness: w.witness,
    },
    minimumCorrectableWeight: 1,
    requireExactDistance: true,
  };
  const a = compileCssDualDistanceResourceArtifact(r);
  assert.equal(a.status, 'verified-css-dual-distance-resource-artifact');
  assert.equal(
    verifyCssDualDistanceResourceArtifact(r, a).status,
    'verified-css-dual-distance-resource-artifact-replay',
  );
  assert.equal(
    compileCssDualDistanceResourceArtifact({ ...r, minimumCorrectableWeight: 2 }).status,
    'css-dual-distance-resource-withheld',
  );
  assert.equal(
    verifyCssDualDistanceResourceArtifact({ ...r, minimumCorrectableWeight: 2 }, a).status,
    'proof-mismatch',
  );
});
