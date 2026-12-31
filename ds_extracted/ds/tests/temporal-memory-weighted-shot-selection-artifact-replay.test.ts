import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileTemporalMemoryWeightedShotSelectionArtifact } from '../src/core/qpu/temporal-memory-weighted-shot-selection-artifact.js';
import { verifyTemporalMemoryWeightedShotSelectionArtifact } from '../src/core/qpu/temporal-memory-weighted-shot-selection-artifact-replay.js';
test('independent method selection replay rejects mislabeling scalable bracket as exact optimum', () => {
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
  assert.equal(
    verifyTemporalMemoryWeightedShotSelectionArtifact(r, p).certificate?.method,
    'scalable-cost-ray',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyTemporalMemoryWeightedShotSelectionArtifact(r, {
      ...p,
      certificate: { ...p.certificate, method: 'exact-integer-frontier' },
    } as unknown as typeof p).status,
    'proof-mismatch',
  );
});
