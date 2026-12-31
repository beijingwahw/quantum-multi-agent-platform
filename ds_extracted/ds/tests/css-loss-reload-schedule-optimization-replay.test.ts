import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeCssLossReloadSchedule } from '../src/research/css-loss-reload-schedule-optimization.js';
import { verifyCssLossReloadSchedule } from '../src/research/css-loss-reload-schedule-optimization-replay.js';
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
test('complete independent path census checks exact reload DP and required geometry proof population', () => {
  const p = optimizeCssLossReloadSchedule(r);
  assert.equal(
    verifyCssLossReloadSchedule(r, p, 8).status,
    'verified-optimal-css-loss-reload-schedule-menu',
  );
  assert.equal(
    verifyCssLossReloadSchedule(r, p, 7).status,
    'independent-css-loss-reload-path-cap-withheld',
  );
  if (p.status !== 'optimal-css-loss-reload-schedule-menu') return;
  assert.equal(
    verifyCssLossReloadSchedule(r, { ...p, evidence: p.evidence.slice(1) }, 8).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyCssLossReloadSchedule(r, { ...p, certificate: { ...p.certificate, totalReloads: 0 } }, 8)
      .status,
    'proof-mismatch',
  );
  const no = { ...r, maximumTotalReloads: 0 };
  assert.equal(
    verifyCssLossReloadSchedule(no, optimizeCssLossReloadSchedule(no), 8).status,
    'verified-infeasible-css-loss-reload-schedule-menu',
  );
});
