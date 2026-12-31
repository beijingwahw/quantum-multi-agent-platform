import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCategoricalShotBudgetDesignArtifact } from '../src/core/qpu/categorical-shot-budget-design-artifact.js';
import { verifyCategoricalShotBudgetDesignArtifact } from '../src/core/qpu/categorical-shot-budget-design-artifact-replay.js';
const design = {
  outcomeCount: 3,
  candidateShotCounts: [4, 8, 16, 32],
  alphaPerEndpoint: { numerator: '1', denominator: '30' },
  maximumFamilyAlpha: { numerator: '1', denominator: '5' },
  gridBits: 8,
  maxIntegerBits: 10000,
  maximumWork: 100000,
  targetWidthUnits: 180,
};
test('prospective shot budget artifact admits only independently verified declared width target under shot cap', () => {
  const r = { design, maximumReplayTerms: 100000, maximumPlannedShots: 32 },
    p = compileCategoricalShotBudgetDesignArtifact(r);
  assert.equal(p.status, 'verified-categorical-shot-budget-design-artifact');
  assert.equal(
    verifyCategoricalShotBudgetDesignArtifact(r, p).status,
    'verified-categorical-shot-budget-design-artifact-replay',
  );
  assert.equal(
    compileCategoricalShotBudgetDesignArtifact({ ...r, maximumPlannedShots: 0 }).status,
    'categorical-shot-budget-design-withheld',
  );
  assert.equal(
    verifyCategoricalShotBudgetDesignArtifact({ ...r, maximumPlannedShots: 0 }, p).status,
    'proof-mismatch',
  );
});
