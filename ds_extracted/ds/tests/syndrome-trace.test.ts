import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  auditSyndromeScheduleTrace,
  compareSyndromeScheduleTraces,
} from '../src/research/syndrome-trace.js';
import type { SyndromeScheduleTrace } from '../src/research/syndrome-trace.js';
import type { SyndromeCheck, SyndromeGroup } from '../src/research/syndrome-partition.js';

const checks: SyndromeCheck[] = [
  { id: 'a', phase: 'X', modules: [0] },
  { id: 'b', phase: 'X', modules: [1] },
];
const groups: SyndromeGroup[] = [{ phase: 'X', checkIds: ['a', 'b'] }];

function trace(
  id: string,
  length: number,
  timesByRound: ReadonlyArray<readonly number[]>,
): SyndromeScheduleTrace {
  return {
    traceId: id,
    contextId: 'synthetic-fixed-context',
    evidenceOrigin: 'synthetic',
    startSlot: 0,
    targetMeanSuccesses: 3,
    rounds: timesByRound.map((times, i) => ({
      windows: [
        {
          groupIndex: 0,
          startSlot: i * length,
          endSlot: (i + 1) * length,
          successes: ['a', 'b'].flatMap((checkId) =>
            times.map((t) => ({ checkId, startSlot: i * length + t - 1, endSlot: i * length + t })),
          ),
        },
      ],
    })),
  };
}

describe('Syndrome schedule trace evidence', () => {
  it('distinguishes clustered repeats and missed rounds even at equal yield, fairness and duration', () => {
    const regular = trace('regular', 10, [[2], [2], [2]]);
    const burst = trace('burst', 10, [[1, 2], [], [1]]);
    const r = compareSyndromeScheduleTraces(2, checks, groups, regular, burst);
    assert.equal(r.comparable, true);
    assert.equal(r.equalAcquiredMeasurements, true);
    assert.equal(r.slotDelta, 0);
    assert.equal(r.baseline.normalizedJainFairness, 1);
    assert.equal(r.candidate.normalizedJainFairness, 1);
    assert.equal(r.baseline.temporalIrregularity, 0);
    assert.ok(r.candidate.temporalIrregularity! > 1);
    assert.equal(r.candidate.repeats, 2);
    assert.equal(r.candidate.repeatFraction, 1 / 3);
    assert.equal(r.candidate.missedFraction, 1 / 3);
    assert.equal(r.logicalAdvantageClaimAllowed, false);
  });

  it('keeps regularity separate from long idle duration and boundary gaps', () => {
    const short = auditSyndromeScheduleTrace(
      2,
      checks,
      groups,
      trace('short', 10, [[2], [2], [2]]),
    );
    const long = auditSyndromeScheduleTrace(2, checks, groups, trace('long', 20, [[2], [2], [2]]));
    assert.equal(short.temporalIrregularity, 0);
    assert.equal(long.temporalIrregularity, 0);
    assert.equal(long.slotsPerRound, 2 * short.slotsPerRound);
    assert.equal(long.maxCompletionGapSlots, 2 * short.maxCompletionGapSlots);
  });

  it('reports missing evidence rather than perfect fairness or regularity', () => {
    const r = auditSyndromeScheduleTrace(2, checks, groups, trace('empty', 10, [[], [], []]));
    assert.equal(r.totalSuccesses, 0);
    assert.equal(r.repeatFraction, null);
    assert.equal(r.normalizedJainFairness, null);
    assert.equal(r.temporalIrregularity, null);
    assert.equal(r.missedFraction, 1);
    assert.equal(r.checksWithNoSuccess, 2);
    assert.equal(r.maxCompletionGapSlots, 30);
    assert.equal(r.stoppedAtFirstTarget, false);
  });

  it('rejects malformed windows and overlapping success intervals', () => {
    const valid = trace('valid', 10, [[1, 2], [1], [1]]);
    const window = valid.rounds[0]!.windows[0]!;
    assert.throws(
      () => auditSyndromeScheduleTrace(2, checks, groups, { ...valid, rounds: [{ windows: [] }] }),
      /every group/,
    );
    assert.throws(
      () =>
        auditSyndromeScheduleTrace(2, checks, groups, {
          ...valid,
          rounds: [{ windows: [{ ...window, startSlot: 1 }] }],
        }),
      /contiguous/,
    );
    assert.throws(
      () =>
        auditSyndromeScheduleTrace(2, checks, groups, {
          ...valid,
          rounds: [
            { windows: [{ ...window, successes: [{ checkId: 'c', startSlot: 0, endSlot: 1 }] }] },
          ],
        }),
      /assigned group/,
    );
    assert.throws(
      () =>
        auditSyndromeScheduleTrace(2, checks, groups, {
          ...valid,
          rounds: [
            {
              windows: [
                {
                  ...window,
                  successes: [
                    { checkId: 'a', startSlot: 0, endSlot: 2 },
                    { checkId: 'a', startSlot: 1, endSlot: 3 },
                  ],
                },
              ],
            },
          ],
        }),
      /overlapping/,
    );
    assert.throws(
      () =>
        auditSyndromeScheduleTrace(2, checks, groups, {
          ...valid,
          rounds: [
            { windows: [{ ...window, successes: [{ checkId: 'a', startSlot: 0, endSlot: 11 }] }] },
          ],
        }),
      /outside group window/,
    );
  });

  it('compares only traces respecting the same first-round stopping target and context', () => {
    const baseline = trace('baseline', 10, [[1], [1], [1]]);
    const extra = trace('extra', 10, [[1], [1], [1], [1]]);
    const unequal = { ...trace('different', 10, [[1], [1], [1]]), targetMeanSuccesses: 2 };
    assert.ok(
      compareSyndromeScheduleTraces(2, checks, groups, baseline, extra).reasons.includes(
        'stopping-target-not-respected',
      ),
    );
    assert.ok(
      compareSyndromeScheduleTraces(2, checks, groups, baseline, unequal).reasons.includes(
        'stopping-target-mismatch',
      ),
    );
    assert.ok(
      compareSyndromeScheduleTraces(2, checks, groups, baseline, {
        ...baseline,
        traceId: 'new',
        evidenceOrigin: 'measured',
      }).reasons.includes('evidence-origin-mismatch'),
    );
    const overshoot = trace('overshoot', 10, [
      [1, 2],
      [1, 2],
    ]);
    const r = compareSyndromeScheduleTraces(2, checks, groups, baseline, overshoot);
    assert.equal(r.comparable, true);
    assert.equal(r.equalAcquiredMeasurements, false);
  });
});
