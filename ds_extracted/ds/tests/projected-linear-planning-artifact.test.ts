import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileProjectedLinearPlanningArtifact } from '../src/core/qpu/projected-linear-planning-artifact.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('core projected linear artifact requires verified normalization and query term evidence', () => {
  const r = {
      system: {
        matrix: [
          [z(2), z(0)],
          [z(0), z(1)],
        ],
        projector: [
          [z(0), z(0)],
          [z(0), z(1)],
        ],
        rhs: [z(1), z(1)],
        coarseVector: [z(1), z(1)],
        amplification: { numerator: '2', denominator: '1' },
        coarseScale: { numerator: '1', denominator: '1' },
        maxIntegerBits: 128,
      },
      epsilon: { numerator: '1', denominator: '10' },
      blockEncodingNormalization: { numerator: '2', denominator: '1' },
      dyadicPrecisionBits: 10,
    },
    p = compileProjectedLinearPlanningArtifact(r);
  assert.equal(p.status, 'compiled-verified-projected-linear-planning-artifact');
  assert.deepEqual(p.certificate?.terms.amplifiedProjectionProbability, {
    numerator: '16',
    denominator: '17',
  });
  assert.equal(p.certificate?.hardwareExecuted, false);
  assert.equal(
    compileProjectedLinearPlanningArtifact({
      ...r,
      blockEncodingNormalization: { numerator: '1', denominator: '1' },
    }).status,
    'projected-linear-core-plan-withheld',
  );
});
