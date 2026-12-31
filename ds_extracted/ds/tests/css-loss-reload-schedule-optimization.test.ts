import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeCssLossReloadSchedule } from '../src/research/css-loss-reload-schedule-optimization.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '00'), '000000011'];
const r = {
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
test('exact persistent-loss reload DP minimizes declared reloads among independently correctable round options', () => {
  const p = optimizeCssLossReloadSchedule(r);
  assert.equal(p.status, 'optimal-css-loss-reload-schedule-menu');
  assert.equal(p.certificate?.totalReloads, 1);
  assert.equal(p.certificate?.totalElapsedTicks, '17');
  assert.deepEqual(p.certificate?.choiceIndices, [0, 0, 1]);
  assert.equal(
    optimizeCssLossReloadSchedule({ ...r, maximumTotalReloads: 0 }).status,
    'infeasible-css-loss-reload-schedule-menu',
  );
  assert.equal(
    optimizeCssLossReloadSchedule({ ...r, maximumTransitions: 1 }).status,
    'css-loss-reload-schedule-work-withheld',
  );
});
