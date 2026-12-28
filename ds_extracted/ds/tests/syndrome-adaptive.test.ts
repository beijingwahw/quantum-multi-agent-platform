import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  planAdaptiveSyndromeRound,
  evaluateSyndromeSubsetStop,
} from '../src/research/syndrome-adaptive.js';
import type {
  AdaptiveSyndromePolicy,
  SyndromeGroupAllocation,
} from '../src/research/syndrome-adaptive.js';
import type { SyndromeScheduleTrace } from '../src/research/syndrome-trace.js';
import type { SyndromeCheck, SyndromeGroup } from '../src/research/syndrome-partition.js';

const checks: SyndromeCheck[] = [
  { id: 'a', phase: 'X', modules: [0] },
  { id: 'b', phase: 'X', modules: [1] },
];
const groups: SyndromeGroup[] = [{ phase: 'X', checkIds: ['a', 'b'] }];
const allocations: SyndromeGroupAllocation[] = [
  { groupIndex: 0, baselineSlots: 100, bufferSlots: 10, hardCapSlots: 200 },
];
const policy: AdaptiveSyndromePolicy = {
  strategy: 'yield-tracking',
  contextId: 'synthetic-code',
  evidenceOrigin: 'synthetic',
  targetYield: 1,
  adjustmentStrength: 0.5,
  maxRoundSlots: 200,
};

function previous(ids: readonly string[], duration = 150): SyndromeScheduleTrace {
  return {
    traceId: 'prior',
    contextId: policy.contextId,
    evidenceOrigin: policy.evidenceOrigin,
    startSlot: 0,
    targetMeanSuccesses: 100,
    rounds: [
      {
        windows: [
          {
            groupIndex: 0,
            startSlot: 0,
            endSlot: duration,
            successes: ids.map((checkId, i) => ({
              checkId,
              startSlot: 10 * i,
              endSlot: 10 * i + 1,
            })),
          },
        ],
      },
    ],
  };
}

describe('Bounded adaptive syndrome policies', () => {
  it('reproduces baseline-anchored clipped yield tracking without drift', () => {
    for (const [ids, expected] of [
      [[], 150],
      [['a'], 150],
      [['a', 'b'], 100],
      [['a', 'a', 'b', 'b'], 75],
    ] as const) {
      const r = planAdaptiveSyndromeRound(2, checks, groups, allocations, policy, previous(ids));
      assert.equal(r.eligible, true);
      assert.equal(r.directives[0]!.cutoffSlots, expected);
    }
    assert.equal(
      planAdaptiveSyndromeRound(2, checks, groups, allocations, policy).worstCaseRoundSlots,
      100,
    );
  });

  it('gap-responsive prioritizes missed checks and terminates on success or a hard cap', () => {
    const r = planAdaptiveSyndromeRound(
      2,
      checks,
      groups,
      allocations,
      { ...policy, strategy: 'gap-responsive' },
      previous(['a', 'a']),
    );
    const d = r.directives[0]!;
    assert.deepEqual(d.priorityCheckIds, ['b']);
    assert.equal(evaluateSyndromeSubsetStop(d, 20, ['a']).stop, false);
    assert.deepEqual(evaluateSyndromeSubsetStop(d, 22, ['a', 'b']), {
      stop: true,
      reason: 'priority-complete',
      missingPriority: [],
    });
    assert.deepEqual(evaluateSyndromeSubsetStop(d, 200, ['a']), {
      stop: true,
      reason: 'hard-cap',
      missingPriority: ['b'],
    });
    assert.equal(
      planAdaptiveSyndromeRound(
        2,
        checks,
        groups,
        allocations,
        { ...policy, strategy: 'gap-responsive' },
        previous(['a', 'b']),
      ).directives[0]!.mode,
      'fixed-cutoff',
    );
  });

  it('bounds complete-subset and preserves fixed cutoff policy', () => {
    const complete = planAdaptiveSyndromeRound(2, checks, groups, allocations, {
      ...policy,
      strategy: 'complete-subset',
    });
    assert.deepEqual(complete.directives[0]!.priorityCheckIds, ['a', 'b']);
    assert.equal(evaluateSyndromeSubsetStop(complete.directives[0]!, 199, ['a']).stop, false);
    assert.equal(
      evaluateSyndromeSubsetStop(complete.directives[0]!, 200, ['a']).reason,
      'hard-cap',
    );
    const fixed = planAdaptiveSyndromeRound(
      2,
      checks,
      groups,
      allocations,
      { ...policy, strategy: 'fixed' },
      previous([]),
    );
    assert.equal(evaluateSyndromeSubsetStop(fixed.directives[0]!, 20, ['a', 'b']).stop, false);
    assert.equal(evaluateSyndromeSubsetStop(fixed.directives[0]!, 100, []).reason, 'fixed-cutoff');
  });

  it('reports cap and global-budget failure instead of silently admitting a changed policy', () => {
    const caps = [{ ...allocations[0]!, hardCapSlots: 120 }];
    const r = planAdaptiveSyndromeRound(
      2,
      checks,
      groups,
      caps,
      { ...policy, maxRoundSlots: 119 },
      previous([]),
    );
    assert.equal(r.eligible, false);
    assert.ok(r.reasons.includes('subset-cap:0'));
    assert.ok(r.reasons.includes('round-slot-budget'));
    assert.equal(r.directives[0]!.requestedSlotsBeforeCap, 150);
    assert.equal(r.directives[0]!.cutoffSlots, 120);
  });

  it('rejects impossible evidence or continuation after the declared stopping target', () => {
    const complete = planAdaptiveSyndromeRound(2, checks, groups, allocations, {
      ...policy,
      strategy: 'complete-subset',
    });
    const d = complete.directives[0]!;
    assert.throws(() => evaluateSyndromeSubsetStop(d, 1, ['a']), /minimum/);
    assert.throws(() => evaluateSyndromeSubsetStop(d, 20, ['c']), /evidence/);
    assert.throws(() => evaluateSyndromeSubsetStop(d, 201, []), /cutoff/);
    assert.throws(
      () =>
        planAdaptiveSyndromeRound(2, checks, groups, allocations, policy, {
          ...previous([]),
          contextId: 'other',
        }),
      /context/,
    );
    const stopped = planAdaptiveSyndromeRound(2, checks, groups, allocations, policy, {
      ...previous(['a', 'b']),
      targetMeanSuccesses: 1,
    });
    assert.deepEqual(stopped.reasons, ['stopping-target-reached']);
    assert.throws(() =>
      planAdaptiveSyndromeRound(2, checks, groups, allocations, {
        ...policy,
        adjustmentStrength: 1.1,
      }),
    );
  });
});
