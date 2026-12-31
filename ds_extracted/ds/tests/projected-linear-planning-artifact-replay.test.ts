import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileProjectedLinearPlanningArtifact } from '../src/core/qpu/projected-linear-planning-artifact.js';
import { verifyProjectedLinearPlanningArtifact } from '../src/core/qpu/projected-linear-planning-artifact-replay.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('independent core artifact replay rejects mutated projected target', () => {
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
  assert.equal(
    verifyProjectedLinearPlanningArtifact(r, p).status,
    'verified-projected-linear-planning-artifact',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing plan');
  bad.certificate.projectedTarget = bad.certificate.projectedTarget.map((x, i) =>
    i === 1 ? z(0) : x,
  );
  assert.equal(verifyProjectedLinearPlanningArtifact(r, bad).status, 'proof-mismatch');
});
