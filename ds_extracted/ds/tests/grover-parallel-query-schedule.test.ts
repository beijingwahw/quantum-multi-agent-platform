import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  scheduleGroverParallelQueries as schedule,
  type GroverParallelScheduleRequest,
} from '../src/research/grover-parallel-query-schedule.js';
const fixture: GroverParallelScheduleRequest = {
  contextId: 'lpt-counterexample',
  programDigest: 'fixture',
  depths: [
    { depth: 3, shots: 2 },
    { depth: 2, shots: 3 },
  ],
  processors: 2,
  accounting: 'paper-grover',
  maxTotalPaperQueries: 10000,
  maxExpandedShots: 100,
  maxExactStates: 10000,
};
test('small exact scheduler improves classical LPT and proves optimal makespan', () => {
  const r = schedule(fixture);
  assert.equal(r.lptMakespan, '7');
  assert.equal(r.selectedMakespan, '6');
  assert.equal(r.lowerBound, '6');
  assert.equal(r.optimalityProven, true);
  assert.deepEqual(
    r.schedules.map((x) => x.depths).sort((a, b) => a[0]!.depth - b[0]!.depth),
    [[{ depth: 2, shots: 3 }], [{ depth: 3, shots: 2 }]],
  );
  const budget = schedule({ ...fixture, maxExactStates: 1 });
  assert.equal(budget.selectedMakespan, '7');
  assert.equal(budget.lowerBound, '6');
  assert.equal(budget.optimalityProven, false);
});
test('separate Grover query and actual preparation/inverse-call accounting', () => {
  const r = schedule({
    ...fixture,
    depths: [
      { depth: 0, shots: 3 },
      { depth: 2, shots: 2 },
    ],
    accounting: 'preparation-calls',
  });
  assert.equal(r.totalPaperQueries, '7');
  assert.equal(r.totalPreparationCalls, '13');
  assert.equal(r.selectedMakespan, '7');
  assert.equal(r.optimalityProven, true);
  assert.throws(() => schedule({ ...fixture, maxExpandedShots: 4 }), /budget/);
  assert.throws(() => schedule({ ...fixture, maxTotalPaperQueries: 11 }), /budget/);
});
test('exact schedules match independent exhaustive processor assignment on 40 seeded small cases', () => {
  let state = 14697;
  const rnd = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16) % 4;
  for (let k = 0; k < 40; k++) {
    const depths = Array.from({ length: 1 + (k % 4) }, (_, depth) => ({
        depth,
        shots: 1 + (rnd() % 2),
      })),
      processors = 2 + (k % 2),
      accounting = k % 2 ? 'paper-grover' : 'preparation-calls';
    const r = schedule({ ...fixture, depths, processors, accounting });
    assert.equal(r.optimalityProven, true);
    const weights = depths.flatMap((d) =>
      Array.from({ length: d.shots }, () =>
        accounting === 'paper-grover' ? Math.max(1, d.depth) : 2 * d.depth + 1,
      ),
    );
    let best = Infinity;
    const loads = Array<number>(processors).fill(0);
    function enumerate(i: number) {
      if (i === weights.length) {
        best = Math.min(best, Math.max(...loads));
        return;
      }
      for (let q = 0; q < processors; q++) {
        loads[q]! += weights[i]!;
        enumerate(i + 1);
        loads[q]! -= weights[i]!;
      }
    }
    enumerate(0);
    assert.equal(Number(r.selectedMakespan), best);
  }
});

test('placement plan digest matches observed fixed-depth experiment regardless of order or accounting', async () => {
  const { certifyGroverAmplitudeConfidence } =
    await import('../src/research/grover-amplitude-confidence.js');
  const placement = schedule(fixture),
    other = schedule({
      ...fixture,
      depths: [...fixture.depths].reverse(),
      accounting: 'preparation-calls',
    });
  const observed = certifyGroverAmplitudeConfidence({
    contextId: fixture.contextId,
    programDigest: fixture.programDigest,
    evidenceOrigin: 'synthetic',
    records: fixture.depths.map((d) => ({ ...d, successes: 1 })),
    confidenceBits: 3,
    resolutionBits: 4,
    maxCellDepthEvaluations: 200,
    maxOracleQueries: 10000,
    processors: 2,
  });
  assert.equal(placement.planDigest, observed.planDigest);
  assert.equal(other.planDigest, observed.planDigest);
  assert.notEqual(schedule({ ...fixture, programDigest: 'other' }).planDigest, observed.planDigest);
});
