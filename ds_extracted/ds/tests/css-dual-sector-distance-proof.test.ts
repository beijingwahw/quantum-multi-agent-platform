import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { verifyCssDualSectorDistanceProof } from '../src/research/css-dual-sector-distance-proof.js';
const h = ['1111000', '1100110', '1010101'];
test('one independently verified sector tree plus parity and XZ duality establishes exact CSS distance', () => {
  const m = { qubits: 7, checks: h, stabilizers: h, weightCutoff: 1 },
    p = produceCssLowerBoundProof(m, 1000),
    w = produceCssLowerBoundProof({ ...m, weightCutoff: 3 }, 1000);
  assert.equal(p.status, 'proved');
  assert.equal(w.status, 'witness');
  if (p.status !== 'proved' || w.status !== 'witness') return;
  const r = {
    qubits: 7,
    xChecks: h,
    zChecks: h,
    xzDualityPermutation: [0, 1, 2, 3, 4, 5, 6],
    provedSector: 'X' as const,
    weightCutoff: 1,
    lowerProof: p.proof,
    upperWitness: w.witness,
  };
  assert.equal(
    verifyCssDualSectorDistanceProof(r).status,
    'verified-exact-css-dual-sector-distance',
  );
  assert.equal(verifyCssDualSectorDistanceProof(r).lowerBound, 3);
  assert.throws(
    () => verifyCssDualSectorDistanceProof({ ...r, xzDualityPermutation: [1, 0, 2, 3, 4, 5, 6] }),
    /exchange both/,
  );
});
test('nonidentity exchange between two different original stabilizer row spaces is verified', () => {
  const x = ['1100'],
    z = ['0011'],
    p = produceCssLowerBoundProof({ qubits: 4, checks: z, stabilizers: x, weightCutoff: 0 }, 100);
  assert.equal(p.status, 'proved');
  if (p.status !== 'proved') return;
  const v = verifyCssDualSectorDistanceProof({
    qubits: 4,
    xChecks: x,
    zChecks: z,
    xzDualityPermutation: [2, 3, 0, 1],
    provedSector: 'X',
    weightCutoff: 0,
    lowerProof: p.proof,
    upperWitness: '1000',
  });
  assert.equal(v.status, 'verified-exact-css-dual-sector-distance');
  assert.equal(v.lowerBound, 1);
});
