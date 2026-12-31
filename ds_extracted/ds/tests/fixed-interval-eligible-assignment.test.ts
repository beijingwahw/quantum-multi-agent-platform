import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFixedIntervalEligibleAssignment,
  type FixedIntervalEligibleAssignmentRequest,
} from '../src/research/fixed-interval-eligible-assignment.js';
import { optimizeFixedIntervalCapacity } from '../src/research/fixed-interval-capacity-flow.js';
const r: FixedIntervalEligibleAssignmentRequest = {
  resources: ['x', 'y'],
  maxStates: 10000,
  maxTransitions: 10000,
  tasks: [
    {
      id: 'A',
      start: 0,
      end: 4,
      eligible: [
        { resource: 'x', value: 10 },
        { resource: 'y', value: 1 },
      ],
    },
    { id: 'B', start: 0, end: 2, eligible: [{ resource: 'x', value: 9 }] },
    { id: 'C', start: 2, end: 4, eligible: [{ resource: 'x', value: 9 }] },
    { id: 'D', start: 1, end: 3, eligible: [{ resource: 'y', value: 11 }] },
  ],
};
test('exact heterogeneous interval DP respects actual eligibility and resource-specific objective', () => {
  const e = optimizeFixedIntervalEligibleAssignment(r);
  assert.equal(e.status, 'certified-optimal');
  assert.equal(e.certificate?.objectiveValue, '29');
  assert.deepEqual(e.certificate?.assignments.map((a) => a.taskId).sort(), ['B', 'C', 'D']);
  assert.equal(
    optimizeFixedIntervalEligibleAssignment({ ...r, maxStates: 1 }).status,
    'search-budget-exhausted',
  );
});
test('homogeneous specialization agrees with independently dual-certified interval flow on small weighted fixtures', () => {
  let seed = 52;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let i = 0; i < 24; i++) {
    const tasks = Array.from({ length: 7 }, (_, j) => {
      const start = draw(5);
      return { id: String(j), start, end: start + 1 + draw(3), value: draw(12) - 3 };
    });
    const x = optimizeFixedIntervalCapacity({ tasks, resources: 2, maxWork: 100000 });
    const y = optimizeFixedIntervalEligibleAssignment({
      ...r,
      tasks: tasks.map((t) => ({
        ...t,
        eligible: r.resources.map((resource) => ({ resource, value: t.value })),
      })),
    });
    assert.equal(y.certificate?.objectiveValue, x.certificate?.objectiveValue);
  }
});

test('heterogeneous interval DP agrees with independent unsorted exhaustive assignment enumeration', () => {
  let seed = 4242;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const resources = ['a', 'b', 'c'];
  for (let i = 0; i < 48; i++) {
    const tasks = Array.from({ length: 7 }, (_, j) => {
      const start = draw(5);
      return {
        id: String(j),
        start,
        end: start + 1 + draw(3),
        eligible: resources
          .filter(() => draw(3) !== 0)
          .map((resource) => ({ resource, value: draw(21) - 7 })),
      };
    });
    const chosen: Array<{ resource: string; start: number; end: number }> = [];
    let best = 0n;
    function enumerate(j: number, score: bigint) {
      if (j === tasks.length) {
        if (score > best) best = score;
        return;
      }
      const t = tasks[j]!;
      enumerate(j + 1, score);
      for (const e of t.eligible) {
        if (chosen.some((a) => a.resource === e.resource && a.start < t.end && t.start < a.end))
          continue;
        chosen.push({ resource: e.resource, start: t.start, end: t.end });
        enumerate(j + 1, score + BigInt(e.value));
        chosen.pop();
      }
    }
    enumerate(0, 0n);
    const actual = optimizeFixedIntervalEligibleAssignment({
      resources,
      tasks,
      maxStates: 100000,
      maxTransitions: 200000,
    });
    assert.equal(actual.status, 'certified-optimal');
    assert.equal(actual.certificate?.objectiveValue, best.toString());
  }
});

test('global concurrent capacity binds over heterogeneous resources without dropping eligible agents', () => {
  const r = {
    resources: ['a', 'b'],
    tasks: [
      { id: 'A', start: 0, end: 3, eligible: [{ resource: 'a', value: 7 }] },
      { id: 'B', start: 1, end: 2, eligible: [{ resource: 'b', value: 8 }] },
      { id: 'C', start: 2, end: 3, eligible: [{ resource: 'b', value: 9 }] },
    ],
    maxStates: 1000,
    maxTransitions: 1000,
  };
  const all = optimizeFixedIntervalEligibleAssignment(r),
    cap = optimizeFixedIntervalEligibleAssignment({ ...r, maxConcurrent: 1 });
  assert.equal(all.certificate?.objectiveValue, '24');
  assert.equal(cap.certificate?.objectiveValue, '17');
  assert.equal(cap.certificate?.peakConcurrent, 1);
  assert.notEqual(all.certificate?.modelDigest, cap.certificate?.modelDigest);
  assert.equal(
    optimizeFixedIntervalEligibleAssignment({ ...r, maxConcurrent: 0 }).certificate?.objectiveValue,
    '0',
  );
});
test('global cap chronological DP agrees with independently enumerated assignments over unsorted intervals', () => {
  let seed = 123;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  const resources = ['a', 'b', 'c'];
  for (let k = 0; k < 32; k++) {
    const tasks = Array.from({ length: 6 }, (_, i) => {
      const start = draw(5);
      return {
        id: String(i),
        start,
        end: start + 1 + draw(3),
        eligible: resources
          .filter(() => draw(3) !== 0)
          .map((resource) => ({ resource, value: draw(15) - 4 })),
      };
    });
    const cap = draw(4),
      selected: Array<{ resource: string; start: number; end: number }> = [];
    let best = 0n;
    function visit(i: number, value: bigint) {
      if (i === tasks.length) {
        if (value > best) best = value;
        return;
      }
      const t = tasks[i]!;
      visit(i + 1, value);
      for (const e of t.eligible) {
        if (selected.some((a) => a.resource === e.resource && a.start < t.end && t.start < a.end))
          continue;
        selected.push({ resource: e.resource, start: t.start, end: t.end });
        if (
          selected.every(
            (a) => selected.filter((b) => b.start <= a.start && a.start < b.end).length <= cap,
          )
        )
          visit(i + 1, value + BigInt(e.value));
        selected.pop();
      }
    }
    visit(0, 0n);
    const p = optimizeFixedIntervalEligibleAssignment({
      resources,
      tasks,
      maxConcurrent: cap,
      maxStates: 10000,
      maxTransitions: 10000,
    });
    assert.equal(p.certificate?.objectiveValue, best.toString());
    assert.ok(p.certificate.peakConcurrent <= cap);
  }
});

test('componentwise future availability dominance prunes only reproducible exact continuations', () => {
  const r = {
    resources: ['a', 'b'],
    tasks: [
      {
        id: 'negative',
        start: 0,
        end: 3,
        eligible: [
          { resource: 'a', value: -5 },
          { resource: 'b', value: -4 },
        ],
      },
      {
        id: 'good',
        start: 1,
        end: 2,
        eligible: [
          { resource: 'a', value: 7 },
          { resource: 'b', value: 6 },
        ],
      },
      { id: 'later', start: 2, end: 4, eligible: [{ resource: 'a', value: 5 }] },
    ],
    maxConcurrent: 1,
    maxStates: 1000,
    maxTransitions: 1000,
  };
  const raw = optimizeFixedIntervalEligibleAssignment(r),
    pruned = optimizeFixedIntervalEligibleAssignment({ ...r, maxDominanceChecks: 10000 });
  assert.equal(pruned.certificate?.objectiveValue, raw.certificate?.objectiveValue);
  assert.ok(pruned.certificate!.dominatedStates > 0);
  assert.ok(pruned.certificate!.transitions < raw.certificate!.transitions);
  const limited = optimizeFixedIntervalEligibleAssignment({ ...r, maxDominanceChecks: 1 });
  assert.equal(limited.certificate?.objectiveValue, raw.certificate?.objectiveValue);
  assert.equal(limited.certificate?.dominanceBudgetExhausted, true);
});
