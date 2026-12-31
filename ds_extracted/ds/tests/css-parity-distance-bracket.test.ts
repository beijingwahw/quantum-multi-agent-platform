import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { verifyCssDistanceProofBracket } from '../src/research/css-distance-proof-bracket.js';
import { verifyCssParityDistanceBracket } from '../src/research/css-parity-distance-bracket.js';
const h = ['1111000', '1100110', '1010101'];
test('two parity-refined lower proofs certify exact Steane distance from weight-one trees without assuming duality', () => {
  const m = { qubits: 7, xChecks: h, zChecks: h },
    p = produceCssLowerBoundProof({ qubits: 7, checks: h, stabilizers: h, weightCutoff: 1 }, 1000),
    w = produceCssLowerBoundProof({ qubits: 7, checks: h, stabilizers: h, weightCutoff: 3 }, 1000);
  assert.equal(p.status, 'proved');
  assert.equal(w.status, 'witness');
  if (p.status !== 'proved' || w.status !== 'witness') return;
  const lower = { weightCutoff: 1, lowerProof: p.proof };
  const e = { x: { ...lower, upperWitness: w.witness }, z: lower };
  assert.equal(verifyCssDistanceProofBracket(m, e).lowerBound, 2);
  const v = verifyCssParityDistanceBracket(m, e);
  assert.equal(v.lowerBound, 3);
  assert.equal(v.upperBound, 3);
  assert.equal(v.status, 'verified-exact-css-distance');
  assert.equal(v.guaranteedCorrectableWeight, 1);
});
