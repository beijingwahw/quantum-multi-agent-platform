import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { verifyCssSectorParityDistanceProof } from '../src/research/css-sector-parity-distance-proof.js';
const h = ['1111000', '1100110', '1010101'];
test('Steane odd logical parity raises a weight-one lower proof from two to three', () => {
  const model = { qubits: 7, checks: h, stabilizers: h, weightCutoff: 1 };
  const p = produceCssLowerBoundProof(model, 1000),
    w = produceCssLowerBoundProof({ ...model, weightCutoff: 3 }, 1000);
  assert.equal(p.status, 'proved');
  assert.equal(w.status, 'witness');
  if (p.status !== 'proved' || w.status !== 'witness') return;
  const v = verifyCssSectorParityDistanceProof({
    model,
    lowerProof: p.proof,
    upperWitness: w.witness,
  });
  assert.equal(v.status, 'verified-exact-css-sector-parity-distance');
  assert.equal(v.lowerBound, 3);
  assert.equal(v.parityClass, 'all-nontrivial-logicals-odd');
});
test('all-kernel-even certificate excludes weight one after zero-weight proof', () => {
  const model = { qubits: 2, checks: ['11'], stabilizers: [], weightCutoff: 0 };
  const p = produceCssLowerBoundProof(model, 100);
  assert.equal(p.status, 'proved');
  if (p.status !== 'proved') return;
  const v = verifyCssSectorParityDistanceProof({ model, lowerProof: p.proof, upperWitness: '11' });
  assert.equal(v.lowerBound, 2);
  assert.equal(v.status, 'verified-exact-css-sector-parity-distance');
  assert.equal(v.parityClass, 'all-kernel-even');
});
