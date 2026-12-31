import assert from 'node:assert/strict';
import { test } from 'node:test';
import { constructIdealBilocalParityStatistics } from '../src/research/temporal-memory-rank.js';
import { compileTemporalBilocalMemoryAdmissionArtifact } from '../src/core/qpu/temporal-bilocal-memory-admission-artifact.js';
test('conditional simultaneous rank/parity admission does not bypass incomplete independent-device declarations', () => {
  const table = constructIdealBilocalParityStatistics({
      visibilityNumerators: [10, 10],
      visibilityDenominator: 10,
      zNumerator: 3,
      xNumerator: 4,
      axisDenominator: 5,
    }),
    model = {
      table: { ...table, weights: table.weights.map((row) => row.map((x) => x * 10000)) },
      rankFailureProbability: { numerator: 1, denominator: 100 },
      parityFailureProbability: { numerator: 1, denominator: 100 },
      maximumJointFailureProbability: { numerator: 1, denominator: 50 },
    },
    r = { model, minimumConditionallyRankCertifiedMemories: 2, requireBothParityWitness: true };
  assert.equal(compileTemporalBilocalMemoryAdmissionArtifact(r).certificate?.admitted, true);
  const bad = compileTemporalBilocalMemoryAdmissionArtifact({
    ...r,
    model: {
      ...model,
      table: {
        ...model.table,
        assumptions: { ...model.table.assumptions, independentDevices: false },
      },
    },
  });
  assert.equal(bad.certificate?.admitted, false);
  assert.ok(bad.certificate?.rejections.includes('declared-device-assumptions-incomplete'));
});
