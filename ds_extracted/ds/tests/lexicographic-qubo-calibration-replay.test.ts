import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  calibrateLexicographicQubo,
  type LexicographicQuboRequest,
} from '../src/research/lexicographic-qubo-calibration.js';
import { verifyLexicographicQuboCalibration } from '../src/research/lexicographic-qubo-calibration-replay.js';
test('independent strict priority replay verifies arbitrary ties and tampering across 32 finite integer QUBOs', () => {
  let seed = 20261231;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return ((seed >>> 16) % 9) - 4;
  };
  for (let i = 0; i < 32; i++) {
    const r: LexicographicQuboRequest = {
      variables: 3,
      criteria: [0, 1, 2].map((k) => ({
        id: 'criterion-' + k,
        constant: random(),
        linear: [random(), random(), random()],
        couplings: [
          { i: 0, j: 1, coefficient: random() },
          { i: 1, j: 2, coefficient: random() },
        ],
      })),
      additiveTolerance: i % 4,
      maxStates: 8,
      maxWork: 100000,
      maxWeightedSolves: i % 7,
    };
    const p = calibrateLexicographicQubo(r);
    assert.equal(
      verifyLexicographicQuboCalibration(r, p).status,
      'verified-exact-lexicographic-QUBO-calibration',
      JSON.stringify(r),
    );
    assert.equal(
      verifyLexicographicQuboCalibration(r, { ...p, weights: ['1', ...p.weights.slice(1)] }).status,
      p.weights[0] === '1' ? 'verified-exact-lexicographic-QUBO-calibration' : 'proof-mismatch',
    );
    assert.equal(
      verifyLexicographicQuboCalibration(r, { ...p, nearOptimalStates: p.nearOptimalStates + 1 })
        .status,
      'proof-mismatch',
    );
  }
});
