import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constructIdealBilocalParityStatistics } from '../src/research/temporal-memory-rank.js';
import { compileTemporalBilocalMemoryAdmissionArtifact } from '../src/core/qpu/temporal-bilocal-memory-admission-artifact.js';
import { verifyTemporalBilocalMemoryAdmissionArtifact } from '../src/core/qpu/temporal-bilocal-memory-admission-artifact-replay.js';
test('independent joint memory admission rejects forged admission without valid independent-device declaration', () => {
  const table = constructIdealBilocalParityStatistics({
      visibilityNumerators: [10, 10],
      visibilityDenominator: 10,
      zNumerator: 3,
      xNumerator: 4,
      axisDenominator: 5,
    }),
    model = {
      table: {
        ...table,
        assumptions: { ...table.assumptions, independentDevices: false },
        weights: table.weights.map((row) => row.map((x) => x * 10000)),
      },
      rankFailureProbability: { numerator: 1, denominator: 100 },
      parityFailureProbability: { numerator: 1, denominator: 100 },
      maximumJointFailureProbability: { numerator: 1, denominator: 50 },
    },
    r = { model, minimumConditionallyRankCertifiedMemories: 2, requireBothParityWitness: true },
    p = compileTemporalBilocalMemoryAdmissionArtifact(r);
  assert.equal(verifyTemporalBilocalMemoryAdmissionArtifact(r, p).certificate?.admitted, false);
  assert.ok(p.certificate);
  assert.equal(
    verifyTemporalBilocalMemoryAdmissionArtifact(r, {
      ...p,
      certificate: { ...p.certificate, admitted: true },
    }).status,
    'proof-mismatch',
  );
});
