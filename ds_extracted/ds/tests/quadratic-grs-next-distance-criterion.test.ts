import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyQuadraticGrsNextDistance } from '../src/research/quadratic-grs-next-distance-criterion.js';
const base = {
  field: { prime: 3, linear: 0, constant: 1 },
  first: { evaluationPoints: [0, 1, 2], multipliers: [1, 1, 1], dimension: 1 },
  definingMatrix: [
    [1, 1],
    [1, 2],
  ],
  maxMinimumSupports: 10,
  maxHalfAssignments: 100,
};
test('next-distance criterion finds exceptional position witness and separately handles near-minimum GRS words', () => {
  const one = certifyQuadraticGrsNextDistance({
    code: {
      ...base,
      second: { evaluationPoints: [0, 1, 2], multipliers: [1, 1, 1], dimension: 3 },
    },
    maxOneDefectSupports: 10,
    maxNearMinimumWords: 100,
    maxHalfAssignments: 1000,
  });
  assert.equal(one.status, 'certified-two-GRS-next-distance-attained');
  assert.equal(one.certificate?.witness?.kind, 'one-exception');
  assert.equal(one.certificate?.exactClassicalDistance, 2);
  const near = certifyQuadraticGrsNextDistance({
    code: {
      ...base,
      second: { evaluationPoints: [0, 1, 2], multipliers: [1, 1, 1], dimension: 2 },
    },
    maxOneDefectSupports: 10,
    maxNearMinimumWords: 100,
    maxHalfAssignments: 1000,
  });
  assert.equal(near.status, 'certified-two-GRS-next-distance-attained');
  assert.equal(near.certificate?.witness?.kind, 'near-minimum');
  assert.equal(near.certificate?.exactClassicalDistance, 3);
});
