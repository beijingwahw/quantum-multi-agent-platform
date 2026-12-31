import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileExponentWeightedPrimeQuditFactoryPlanningArtifact } from '../src/core/qpu/exponent-weighted-prime-qudit-factory-planning-artifact.js';
import { verifyExponentWeightedPrimeQuditFactoryPlanningArtifact } from '../src/core/qpu/exponent-weighted-prime-qudit-factory-planning-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('earliest independently verified factory attempt cap meets original modeled joint goal with exact raw resource bound', () => {
  const points = Array.from({ length: 25 }, (_, i) => [Math.floor(i / 5), i % 5] as const);
  const rows = [
    (_x: number, _y: number) => 1,
    (x: number, _y: number) => x,
    (x: number, y: number) => y,
    (x: number, _y: number) => x * x,
    (x: number, y: number) => x * y,
    (x: number, y: number) => y * y,
  ].map((fn) => points.map(([x, y]) => fn(x, y) % 5));
  const parent = {
    code: { prime: 5, rows, exponents: Array<number>(25).fill(1), punctures: [0, 5] },
    siteWeights: Array.from({ length: 23 }, (_, i) =>
      i === 8 ? [1, 1, 0, 0, 0] : i === 13 ? [1, 0, 0, 1, 0] : [1, 0, 0, 0, 0],
    ),
    maxStates: 15625,
    maxTransitions: 1000,
    maxIntegerBits: 256,
  };

  const factory = {
    round: parent,
    requiredAcceptedBlocks: 2,
    minimumModeledCorrectOutputs: 3,
    maximumAttempts: 4,
    maximumRawInputStates: 92,
    minimumJointProbability: f(1, 8),
    maxStates: 1000,
    maxTransitions: 1000,
    maxIntegerBits: 512,
  };
  const r = {
    factory,
    maxIndependentWorkPerCertificate: 100000,
    maximumExpectedRawInputStates: f(253, 4),
  };
  const e = compileExponentWeightedPrimeQuditFactoryPlanningArtifact(r);
  assert.equal(e.certificate?.selectedMaximumAttempts, 3);
  assert.equal(
    verifyExponentWeightedPrimeQuditFactoryPlanningArtifact(r, e).certificate
      ?.selectedMaximumAttempts,
    3,
  );
  const tight = { ...r, maximumExpectedRawInputStates: f(63) };
  const denied = compileExponentWeightedPrimeQuditFactoryPlanningArtifact(tight);
  assert.equal(denied.certificate?.selectedMaximumAttempts, null);
  assert.equal(denied.certificate?.earliestCertifiedAttemptHorizon, 3);
  assert.equal(
    verifyExponentWeightedPrimeQuditFactoryPlanningArtifact(tight, denied).certificate?.admitted,
    false,
  );
  assert.equal(
    verifyExponentWeightedPrimeQuditFactoryPlanningArtifact(tight, e).status,
    'proof-mismatch',
  );
});
