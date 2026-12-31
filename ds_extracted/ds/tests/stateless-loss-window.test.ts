import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planStatelessLossWindows as plan,
  type StatelessLossWindowRequest,
} from '../src/research/stateless-loss-window-plan.js';
import { replayStatelessWindowParity as parity } from '../src/research/stateless-loss-window-parity.js';
const base: StatelessLossWindowRequest = {
  contextId: 'ctx',
  modelDigest: 'dem',
  tickUnit: 'tick',
  rounds: Array.from({ length: 13 }, (_, i) => ({
    readoutTick: 10 * i,
    syndromeReadyTick: 10 * i + 1,
    heraldReadyTick: 10 * i + 2,
  })),
  terminalReadoutTick: 130,
  terminalReadyTick: 132,
  coreRounds: 6,
  leftContextRounds: 6,
  rightContextRounds: 6,
  mergeShortFinalCore: true,
  workerCount: 1,
  inferenceTicks: 5,
  feedbackDeadlineTicks: 100,
  schedule: 'core-order-fifo',
  maxLiveInputRows: 100,
  maxPendingResults: 10,
  maxWork: 10000,
};
test('exclusive 6-round cores merge the final tail and wait for delayed right-context heralds', () => {
  const r = plan(base);
  assert.deepEqual(
    r.windows.map((w) => [
      w.coreStart,
      w.coreEndExclusive,
      w.contextStart,
      w.contextEndExclusive,
      w.includesTerminalReadout,
    ]),
    [
      [0, 6, 0, 12, false],
      [6, 13, 0, 13, true],
    ],
  );
  assert.equal(r.windows[0]?.readyTick, '112');
  assert.equal(r.windows[1]?.readyTick, '132');
  const delayed = plan({
    ...base,
    rounds: base.rounds.map((x, i) => (i === 3 ? { ...x, heraldReadyTick: 170 } : x)),
  });
  assert.equal(delayed.windows[0]?.readyTick, '170');
  assert.equal(delayed.windows[1]?.readyTick, '170');
  assert.equal(delayed.windows[0]?.startTick, '170');
  assert.equal(delayed.admitted, false);
});
test('ready-first stateless windows may finish later cores early but must retain in-order commit semantics', () => {
  const o = {
    ...base,
    rounds: Array.from({ length: 4 }, (_, i) => ({
      readoutTick: 10 * i,
      syndromeReadyTick: 10 * i,
      heraldReadyTick: i === 0 ? 100 : 10 * i,
    })),
    terminalReadoutTick: 40,
    terminalReadyTick: 40,
    coreRounds: 2,
    leftContextRounds: 0,
    rightContextRounds: 0,
    feedbackDeadlineTicks: 50,
  };
  const fifo = plan(o),
    ready = plan({ ...o, schedule: 'ready-window-first' });
  assert.deepEqual(
    fifo.windows.map((w) => w.startTick),
    ['100', '105'],
  );
  assert.deepEqual(
    ready.windows.map((w) => w.startTick),
    ['100', '40'],
  );
  assert.deepEqual(
    ready.windows.map((w) => w.commitTick),
    ['105', '105'],
  );
  assert.equal(ready.peakPendingWindowResults, 1);
  assert.equal(ready.finalCommitTick, '105');
  assert.equal(fifo.finalCommitTick, '110');
  assert.deepEqual(ready.missedWindowIds, [0, 1]);
  assert.equal(
    plan({ ...o, schedule: 'ready-window-first', maxPendingResults: 0 }).admitted,
    false,
  );
});
test('48 independent discrete-time occupancy scans verify raw evidence, worker copies and commit backlog', () => {
  let seed = 712;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let c = 0; c < 48; c++) {
    const count = 1 + rng(9),
      rounds = Array.from({ length: count }, (_, i) => ({
        readoutTick: i * 3,
        syndromeReadyTick: i * 3 + rng(7),
        heraldReadyTick: i * 3 + rng(11),
      }));
    const o: StatelessLossWindowRequest = {
      ...base,
      rounds,
      terminalReadoutTick: count * 3,
      terminalReadyTick: count * 3 + rng(5),
      coreRounds: 1 + rng(4),
      leftContextRounds: rng(4),
      rightContextRounds: rng(4),
      workerCount: 1 + rng(3),
      inferenceTicks: 1 + rng(6),
      mergeShortFinalCore: rng(2) === 1,
      schedule: rng(2) === 1 ? 'core-order-fifo' : 'ready-window-first',
    };
    const r = plan(o),
      covered = new Array<number>(count).fill(0);
    for (const w of r.windows) {
      for (let i = w.coreStart; i < w.coreEndExclusive; i++) covered[i]!++;
      for (let i = w.contextStart; i < w.contextEndExclusive; i++)
        assert.ok(
          Number(w.startTick) >= Math.max(rounds[i]!.syndromeReadyTick, rounds[i]!.heraldReadyTick),
        );
      assert.equal(Number(w.completionTick) - Number(w.startTick), o.inferenceTicks);
    }
    assert.ok(covered.every((x) => x === 1));
    let rawPeak = 0,
      copiesPeak = 0,
      combinedPeak = 0,
      backlogPeak = 0;
    for (let t = 0; t <= Number(r.finalCommitTick); t++) {
      let raw = 0,
        copies = 0,
        backlog = 0;
      for (let i = 0; i < count; i++) {
        const uses = r.windows.filter((w) => w.contextStart <= i && i < w.contextEndExclusive);
        const last = Math.max(...uses.map((w) => Number(w.startTick)));
        if (rounds[i]!.syndromeReadyTick <= t && t < last) raw++;
        if (rounds[i]!.heraldReadyTick <= t && t < last) raw++;
      }
      if (o.terminalReadyTick <= t && t < Number(r.windows.at(-1)!.startTick)) raw++;
      const workers = new Set<number>();
      for (const w of r.windows) {
        if (Number(w.startTick) <= t && t < Number(w.completionTick)) {
          assert.ok(!workers.has(w.worker));
          workers.add(w.worker);
          copies +=
            2 * (w.contextEndExclusive - w.contextStart) + (w.includesTerminalReadout ? 1 : 0);
        }
        if (Number(w.completionTick) <= t && t < Number(w.commitTick)) backlog++;
      }
      rawPeak = Math.max(rawPeak, raw);
      copiesPeak = Math.max(copiesPeak, copies);
      combinedPeak = Math.max(combinedPeak, raw + copies);
      backlogPeak = Math.max(backlogPeak, backlog);
    }
    assert.deepEqual(
      [
        r.peakRawRetainedRows,
        r.peakInFlightCopiedRows,
        r.peakCombinedInputRows,
        r.peakPendingWindowResults,
      ],
      [rawPeak, copiesPeak, combinedPeak, backlogPeak],
      'case ' + c,
    );
  }
});
test('seam event belongs only to its exclusive core; local mistakes can cancel globally', () => {
  const p = plan(base);
  const o = {
    plan: base,
    expectedPlanDigest: p.planDigest,
    logicalOrder: ['L'],
    maxWork: 1000,
    predictions: p.windows.map((w, i) => ({
      windowId: w.id,
      completionTick: Number(w.completionTick),
      logicalWord: i === 0 ? '1' : '0',
    })),
    referenceEvents: [{ id: 'seam', roundIndex: 6, logicalIds: ['L'] }],
  };
  const x = parity(o);
  assert.deepEqual(
    x.records.map((w) => w.referenceWord),
    ['0', '1'],
  );
  assert.deepEqual(x.incorrectCoreIds, [0, 1]);
  assert.equal(x.finalParityCorrect, true);
  assert.equal(x.finalPredictedWord, '1');
  const terminal = parity({
    ...o,
    referenceEvents: [
      ...o.referenceEvents,
      { id: 'terminal', roundIndex: null, logicalIds: ['L'] },
    ],
  });
  assert.equal(terminal.finalReferenceWord, '0');
  assert.equal(terminal.finalParityCorrect, false);
  assert.throws(
    () => parity({ ...o, predictions: [o.predictions[0]!, o.predictions[0]!] }),
    /duplicate/,
  );
  assert.throws(
    () =>
      parity({
        ...o,
        predictions: [{ ...o.predictions[0]!, completionTick: 0 }, o.predictions[1]!],
      }),
    /noncausal/,
  );
  assert.throws(
    () => parity({ ...o, referenceEvents: [o.referenceEvents[0]!, o.referenceEvents[0]!] }),
    /duplicate/,
  );
});
test('clock, model and explicit work limits cannot be bypassed', () => {
  assert.throws(() => plan({ ...base, terminalReadyTick: 0 }), /context/);
  assert.throws(() => plan({ ...base, maxWork: 1 }), /work budget/);
  assert.throws(
    () => plan({ ...base, rounds: [{ readoutTick: 3, heraldReadyTick: 2, syndromeReadyTick: 3 }] }),
    /chronology/,
  );
  assert.equal(plan({ ...base, maxLiveInputRows: 0 }).admitted, false);
});
