import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  auditFrozenBandwidthSweep,
  type FrozenBandwidthAuditRequest,
} from '../src/research/frozen-bandwidth-audit.js';
const fixture: FrozenBandwidthAuditRequest = {
  contextId: 'heldout',
  metricId: 'balanced-accuracy',
  featureTransformDigest: 'frozen',
  featureFitScope: 'source-training-only',
  selectionFrozenAtMs: 20,
  declaredBandwidthGrid: [0.1, 0.5, 1],
  sourceTraining: { digest: 'train', groupIds: ['f1'] },
  sourceValidation: { digest: 'val', groupIds: ['f2'] },
  sourceHoldout: { digest: 'hold', groupIds: ['f3'] },
  shiftedTarget: { digest: 'target', groupIds: ['f4'] },
  sourceShortlistTolerance: 0.02,
  models: [0.1, 0.5, 1].map((bandwidth, i) => {
    const modelDigest = 'model' + i;
    const evidence = (splitDigest: string, score: number, observedAtMs: number) => ({
      modelDigest,
      splitDigest,
      score,
      observedAtMs,
    });
    return {
      bandwidth,
      modelDigest,
      featureTransformDigest: 'frozen',
      trainSplitDigest: 'train',
      modelFrozenAtMs: 5,
      sourceValidation: evidence('val', [0.89, 0.91, 0.92][i]!, 10),
      sourceHoldout: evidence('hold', [0.9, 0.92, 0.91][i]!, 25),
      shiftedTarget: evidence('target', [0.88, 0.8, 0.75][i]!, 30),
    };
  }),
};
test('source selection remains fixed while target optimum and regret are retrospective', () => {
  const r = auditFrozenBandwidthSweep(fixture);
  assert.equal(r.sourceSelectedBandwidth, 1);
  assert.deepEqual(r.sourceOnlyShortlist, [0.5, 1]);
  assert.deepEqual(r.targetRetrospectiveBestBandwidths, [0.1]);
  assert.equal(r.targetDirection, 'overshoot');
  assert.ok(Math.abs(r.targetScoreRegret - 0.13) < 1e-12);
  const other = auditFrozenBandwidthSweep({
    ...fixture,
    models: fixture.models.map((m, i) => ({
      ...m,
      shiftedTarget: { ...m.shiftedTarget, score: [0.6, 0.7, 0.99][i]! },
    })),
  });
  assert.equal(other.sourceSelectedBandwidth, 1);
  assert.equal(other.targetScoreRegret, 0);
  assert.equal(other.deploymentBandwidthSelectedFromTarget, false);
});
test('duplicate groups, stale model and target preselection fail closed', () => {
  assert.throws(
    () =>
      auditFrozenBandwidthSweep({
        ...fixture,
        shiftedTarget: { ...fixture.shiftedTarget, groupIds: ['f1'] },
      }),
    /group/,
  );
  assert.throws(
    () =>
      auditFrozenBandwidthSweep({
        ...fixture,
        models: fixture.models.map((m, i) =>
          i === 0 ? { ...m, shiftedTarget: { ...m.shiftedTarget, modelDigest: 'stale' } } : m,
        ),
      }),
    /provenance/,
  );
  assert.throws(
    () =>
      auditFrozenBandwidthSweep({
        ...fixture,
        models: fixture.models.map((m, i) =>
          i === 0 ? { ...m, shiftedTarget: { ...m.shiftedTarget, observedAtMs: 19 } } : m,
        ),
      }),
    /freeze/,
  );
  assert.throws(
    () => auditFrozenBandwidthSweep({ ...fixture, models: fixture.models.slice(1) }),
    /complete/,
  );
});
test('ties do not manufacture a strict overshoot', () => {
  const r = auditFrozenBandwidthSweep({
    ...fixture,
    models: fixture.models.map((m) => ({
      ...m,
      shiftedTarget: { ...m.shiftedTarget, score: 0.9 },
    })),
  });
  assert.deepEqual(r.targetRetrospectiveBestBandwidths, [0.1, 0.5, 1]);
  assert.equal(r.targetDirection, 'includes-selected-or-ambiguous');
  assert.equal(r.targetScoreRegret, 0);
});
