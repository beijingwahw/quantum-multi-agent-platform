import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileComplexDephasingRecoveryPlanningArtifact } from '../src/core/qpu/complex-dephasing-recovery-planning-artifact.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
const r = {
  labels: [
    {
      id: 'p',
      weightedCorrelation: [
        [z(1, 2), z(0, 2, 1)],
        [z(0, 2, -1), z(1, 2)],
      ],
    },
    {
      id: 'm',
      weightedCorrelation: [
        [z(1, 2), z(0, 2, -1)],
        [z(0, 2, 1), z(1, 2)],
      ],
    },
  ],
  maxPartitions: 2,
  maxIntegerBits: 128,
  dyadicDualBits: 4,
  maxPrimalPhaseAssignments: 4,
  maxDualPsdChecks: 32,
  maxTotalPhaseAssignments: 12,
  maxTotalDualPsdChecks: 96,
};
test('core returns exact mathematical recovery correlations with scope and evidence', () => {
  const p = compileComplexDephasingRecoveryPlanningArtifact(r);
  assert.equal(p.status, 'compiled-verified-complex-dephasing-recovery-plan');
  assert.deepEqual(
    p.certificate?.plan.cells.map((x) => x.labelIds),
    [['p'], ['m']],
  );
  assert.deepEqual(p.certificate?.plan.exactGlobalOptimum, { numerator: '1', denominator: '1' });
  assert.equal(p.certificate?.hardwareRecoveryExecuted, false);
  assert.equal(
    compileComplexDephasingRecoveryPlanningArtifact({ ...r, maxPartitions: 1 }).status,
    'complex-dephasing-core-search-withheld',
  );
});
