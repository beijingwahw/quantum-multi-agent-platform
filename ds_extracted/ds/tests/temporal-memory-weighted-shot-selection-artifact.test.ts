import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileTemporalMemoryWeightedShotSelectionArtifact } from '../src/core/qpu/temporal-memory-weighted-shot-selection-artifact.js';
test('scalable conditional bracket is explicitly not exact optimum when full integer grid exceeds bounded size', () => {
  const r = {
      links: 2,
      requiredObservedThirdSingularValueSquaredLower: { numerator: '1', denominator: '1000000' },
      failureProbability: { numerator: 1, denominator: 1000 },
      settingCosts: [1, 2, 4, 8],
      maxShotsPerSetting: 1000000000,
      maximumTransitions: 1000000,
      maximumReplayTransitions: 1000000,
      maximumBinarySteps: 100,
      maximumIntegerBits: 1024,
      allowScalableFallback: true,
    },
    p = compileTemporalMemoryWeightedShotSelectionArtifact(r);
  assert.equal(p.certificate?.method, 'scalable-cost-ray');
  assert.equal(p.certificate?.decision, 'admit-verified-scalable-feasible-cost-bracket');
  assert.equal(
    compileTemporalMemoryWeightedShotSelectionArtifact({ ...r, allowScalableFallback: false })
      .status,
    'temporal-weighted-shot-exact-proof-withheld',
  );
});
