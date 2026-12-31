import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { verifyCssDistanceProofBracket } from '../src/research/css-distance-proof-bracket.js';
const h = ['1111000', '1100110', '1010101'];
const m = { qubits: 7, xChecks: h, zChecks: h };
test('both independently replayed lower trees and a single sector witness suffice for exact CSS distance', () => {
  const p = produceCssLowerBoundProof(
    { qubits: 7, checks: h, stabilizers: h, weightCutoff: 2 },
    1000,
    { halfPacking: true },
  );
  const w = produceCssLowerBoundProof(
    { qubits: 7, checks: h, stabilizers: h, weightCutoff: 3 },
    1000,
  );
  assert.equal(p.status, 'proved');
  assert.equal(w.status, 'witness');
  if (p.status !== 'proved' || w.status !== 'witness') return;
  const x = { weightCutoff: 2, lowerProof: p.proof, upperWitness: w.witness };
  const z = { weightCutoff: 2, lowerProof: p.proof };
  const result = verifyCssDistanceProofBracket(m, { x, z });
  assert.equal(result.status, 'verified-exact-css-distance');
  assert.equal(result.encodedQubits, 1);
  assert.equal(result.lowerBound, 3);
  assert.equal(result.upperBound, 3);
  assert.equal(result.guaranteedCorrectableWeight, 1);
  assert.equal(
    verifyCssDistanceProofBracket(m, { x: z, z }).status,
    'verified-css-distance-bracket',
  );
  assert.throws(
    () => verifyCssDistanceProofBracket(m, { x: { ...x, upperWitness: h[0]! }, z }),
    /Invalid nontrivial/,
  );
  assert.throws(
    () => verifyCssDistanceProofBracket(m, { x, z: { ...z, weightCutoff: 1 } }),
    /digest/,
  );
  assert.throws(
    () => verifyCssDistanceProofBracket({ ...m, zChecks: [...h, '1000000'] }, { x, z }),
    /Noncommuting/,
  );
});
