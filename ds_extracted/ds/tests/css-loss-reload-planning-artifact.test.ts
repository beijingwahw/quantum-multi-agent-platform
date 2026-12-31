import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssLossReloadPlanningArtifact } from '../src/core/qpu/css-loss-reload-planning-artifact.js';
import { verifyCssLossReloadPlanningArtifact } from '../src/core/qpu/css-loss-reload-planning-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '00'), '000000011'];
const optimization = {
  geometry: {
    qubits: 9,
    xChecks: checks,
    zChecks: checks,
    maximumRegions: 100,
    maximumRankWork: 100000,
  },
  initialErasures: [],
  rounds: [
    {
      id: 'a',
      newlyLocatedErasures: [7],
      maximumUnknownErrors: 1,
      durationTicks: 5,
      reloadOptions: [[]],
    },
    {
      id: 'b',
      newlyLocatedErasures: [8],
      maximumUnknownErrors: 1,
      durationTicks: 5,
      reloadOptions: [[], [7]],
    },
    {
      id: 'c',
      newlyLocatedErasures: [7],
      maximumUnknownErrors: 1,
      durationTicks: 5,
      reloadOptions: [[], [7], [8], [7, 8]],
    },
  ],
  assumption: 'ideal-logical-recovery-between-declared-rounds' as const,
  reloadTicksPerSlot: 2,
  maximumTotalReloads: 2,
  maximumTotalTicks: 20,
  maximumTransitions: 100,
  maximumGeometryProofs: 16,
  maximumDeclaredTotalRegions: 1600,
  maximumDeclaredTotalRankWork: 1600000,
};
test('minimum reload schedule artifact materializes selected reloads and independent absolute time ledger', () => {
  const r = { optimization, maximumCompletePaths: 8 },
    p = compileCssLossReloadPlanningArtifact(r);
  assert.equal(p.status, 'verified-css-loss-reload-planning-artifact');
  assert.equal(
    verifyCssLossReloadPlanningArtifact(r, p).status,
    'verified-css-loss-reload-planning-artifact-replay',
  );
  assert.deepEqual(
    p.artifact?.rows.map((x) => x.reloadBefore),
    [[], [], [7]],
  );
  assert.equal(p.artifact?.totalElapsedTicks, '17');
  assert.equal(
    compileCssLossReloadPlanningArtifact({ ...r, maximumCompletePaths: 7 }).status,
    'css-loss-reload-plan-withheld',
  );
  if (!p.artifact) return;
  assert.equal(
    verifyCssLossReloadPlanningArtifact(r, {
      ...p,
      artifact: { ...p.artifact, totalElapsedTicks: '16' },
    }).status,
    'proof-mismatch',
  );
});
