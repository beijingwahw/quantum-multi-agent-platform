import assert from 'node:assert/strict';
import { test } from 'node:test';
import { optimizeCssLossReloadSchedule } from '../src/research/css-loss-reload-schedule-optimization.js';
import { verifyCssLossReloadSchedule } from '../src/research/css-loss-reload-schedule-optimization-replay.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '00'), '000000011'];
test('32 seeded declared reload menus cross-check independent complete path census under repeated losses and budgets', () => {
  let seed = 987;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 32; i++) {
    const rounds = Array.from({ length: 3 }, (_, j) => ({
      id: String(j),
      newlyLocatedErasures: draw(3) === 0 ? [] : [7 + draw(2)],
      maximumUnknownErrors: 1,
      durationTicks: 1 + draw(5),
      reloadOptions: [[], [7], [8], [7, 8]].slice(0, 1 + draw(4)),
    }));
    const m = {
      geometry: {
        qubits: 9,
        xChecks: checks,
        zChecks: checks,
        maximumRegions: 100,
        maximumRankWork: 100000,
      },
      initialErasures: [],
      rounds,
      assumption: 'ideal-logical-recovery-between-declared-rounds' as const,
      reloadTicksPerSlot: draw(4),
      maximumTotalReloads: draw(5),
      maximumTotalTicks: 5 + draw(15),
      maximumTransitions: 1000,
      maximumGeometryProofs: 64,
      maximumDeclaredTotalRegions: 6400,
      maximumDeclaredTotalRankWork: 6400000,
    };
    const p = optimizeCssLossReloadSchedule(m),
      v = verifyCssLossReloadSchedule(m, p, 64);
    assert.equal(
      v.status,
      p.status === 'optimal-css-loss-reload-schedule-menu'
        ? 'verified-optimal-css-loss-reload-schedule-menu'
        : 'verified-infeasible-css-loss-reload-schedule-menu',
    );
  }
});
