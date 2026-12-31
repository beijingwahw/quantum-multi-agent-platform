import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admitCzzdProjectedBasisConditions } from '../src/research/czzd-projected-basis-admission.js';
const approximation = Array.from({ length: 8 }, (_, i) =>
  Array.from({ length: 8 }, (_, j) => ({
    realNumerator: i === j ? '1' : '0',
    imaginaryNumerator: '0',
    denominator: '1',
  })),
);
test('exact modular projection admits all four matching Lemma C4 residue conditions without claiming axes or synthesis', () => {
  const r = {
      projection: { approximation, fractionalGridBits: 8, maxRationalBits: 4096 },
      maxReferenceTransitions: 1_000_000,
      maxProjectionTransitions: 20_000,
    },
    p = admitCzzdProjectedBasisConditions(r);
  assert.equal(p.status, 'projected-matrix-Lemma-C4-modular-premise-admitted');
  assert.deepEqual(p.certificate?.residues, { deltaT: 278, deltaK: 26, deltaB: 994, deltaP: 649 });
  assert.equal(p.certificate?.matchingInputResiduesVerified, true);
  assert.equal(p.certificate?.realCompatibleAxesFound, false);
});
