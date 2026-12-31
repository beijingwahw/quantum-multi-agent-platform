import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssLossAwareRoundScheduleArtifact } from '../src/core/qpu/css-loss-aware-round-schedule-artifact.js';
import { verifyCssLossAwareRoundScheduleArtifact } from '../src/core/qpu/css-loss-aware-round-schedule-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '00'), '000000011'];
const r = {
  geometryModel: {
    qubits: 9,
    xChecks: checks,
    zChecks: checks,
    maximumRegions: 100,
    maximumRankWork: 100000,
  },
  initialErasures: [],
  rounds: [
    {
      id: 'r0',
      reloadBefore: [],
      newlyLocatedErasures: [7],
      maximumUnknownErrors: 1,
      durationTicks: 5,
    },
    {
      id: 'r1',
      reloadBefore: [],
      newlyLocatedErasures: [8],
      maximumUnknownErrors: 1,
      durationTicks: 5,
    },
    {
      id: 'r2',
      reloadBefore: [7, 8],
      newlyLocatedErasures: [],
      maximumUnknownErrors: 1,
      durationTicks: 5,
    },
  ],
  reloadTicksPerSlot: 2,
  maximumTotalReloads: 2,
  maximumTotalTicks: 19,
  maximumDecompositionWorkPerRound: 100000,
  maximumDeclaredTotalRegions: 300,
  maximumDeclaredTotalRankWork: 300000,
  maximumDeclaredTotalGlobalNodes: 0,
  maximumDeclaredTotalDecompositionWork: 300000,
  assumption: 'ideal-logical-recovery-between-declared-rounds' as const,
};
test('verified persistent loss schedule accumulates located erasures, charges explicit reloads, and binds round guarantees', () => {
  const p = compileCssLossAwareRoundScheduleArtifact(r);
  assert.equal(p.status, 'verified-css-loss-round-schedule-artifact');
  assert.equal(p.artifact?.totalElapsedTicks, '19');
  assert.deepEqual(
    p.artifact?.rows.map((x) => x.activeErasures),
    [[7], [7, 8], []],
  );
  assert.equal(
    verifyCssLossAwareRoundScheduleArtifact(r, p).status,
    'verified-css-loss-round-schedule-artifact-replay',
  );
  assert.equal(
    compileCssLossAwareRoundScheduleArtifact({ ...r, maximumTotalTicks: 18 }).status,
    'css-loss-round-schedule-withheld',
  );
  assert.throws(
    () =>
      compileCssLossAwareRoundScheduleArtifact({
        ...r,
        rounds: [{ ...r.rounds[0]!, reloadBefore: [0] }, ...r.rounds.slice(1)],
      }),
    /not currently erased/,
  );
  if (!p.artifact) return;
  assert.equal(
    verifyCssLossAwareRoundScheduleArtifact(r, {
      ...p,
      artifact: { ...p.artifact, totalElapsedTicks: '18' },
    }).status,
    'proof-mismatch',
  );
});
