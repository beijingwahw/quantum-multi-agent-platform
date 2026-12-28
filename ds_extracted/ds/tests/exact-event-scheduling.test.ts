import assert from 'node:assert/strict';
import { test } from 'node:test';
import { solveExactEventSchedule } from '../src/research/exact-event-scheduling.js';
import {
  evaluateEventScheduleGap,
  scheduleEventDrivenOperations,
  verifyEventDrivenSchedule,
  type EventDrivenOperation,
} from '../src/research/event-driven-scheduling.js';
const improvement: EventDrivenOperation[] = [
  { id: '0', durationCycles: 1, resources: ['a', 'b'], priority: 0 },
  { id: '1', durationCycles: 2, resources: ['a', 'b'], priority: 1 },
  { id: '2', durationCycles: 2, resources: ['a', 'b'], dependencies: ['1'], priority: 4 },
  { id: '3', durationCycles: 4, resources: ['a'], priority: 3 },
  { id: '4', durationCycles: 2, resources: ['b'], dependencies: ['0'], priority: 2 },
];
test('exact bounded classical reference improves a greedy schedule and independently verifies the incumbent', () => {
  const r = solveExactEventSchedule({ operations: improvement, maxNodes: 10000 });
  assert.equal(r.status, 'proven-optimal');
  assert.equal(r.initialGreedyMakespan, 11);
  assert.equal(r.schedule.makespanCycles, 9);
  assert.equal(r.lowerBoundCycles, '9');
  assert.equal(verifyEventDrivenSchedule(improvement, r.schedule).valid, true);
  const stopped = solveExactEventSchedule({ operations: improvement, maxNodes: 1 });
  assert.equal(stopped.status, 'budget-exhausted');
  assert.equal(stopped.exploredNodes, 1);
  assert.equal(stopped.absoluteGapCycles, '2');
  assert.equal(stopped.schedule.makespanCycles, 11);
});
test('proves a case where elementary resource/precedence lower bounds are not tight', () => {
  const ops: EventDrivenOperation[] = [
    { id: '0', durationCycles: 5, resources: ['a'], priority: 0 },
    { id: '1', durationCycles: 4, resources: ['a', 'b'], priority: 0 },
    { id: '2', durationCycles: 2, resources: ['a', 'b'], priority: 1 },
    { id: '3', durationCycles: 1, resources: ['b'], dependencies: ['0'], priority: 4 },
    { id: '4', durationCycles: 4, resources: ['a', 'b'], dependencies: ['2'], priority: 4 },
  ];
  const r = solveExactEventSchedule({ operations: ops, maxNodes: 10000 });
  assert.equal(r.status, 'proven-optimal');
  assert.equal(r.schedule.makespanCycles, 16);
  assert.equal(evaluateEventScheduleGap(ops, r.schedule).status, 'feasible-gap');
  assert.ok(r.exploredNodes > 0);
});
function exhaustiveOptimum(ops: readonly EventDrivenOperation[]): number {
  let best = Infinity;
  function search(done: Map<string, number>, free: Map<string, number>, makespan: number): void {
    if (done.size === ops.length) {
      best = Math.min(best, makespan);
      return;
    }
    for (const op of ops) {
      if (done.has(op.id) || op.dependencies?.some((dep) => !done.has(dep))) continue;
      const start = Math.max(
          0,
          ...(op.dependencies ?? []).map((dep) => done.get(dep)!),
          ...op.resources.map((r) => free.get(r) ?? 0),
        ),
        end = start + op.durationCycles;
      const d = new Map(done),
        f = new Map(free);
      d.set(op.id, end);
      for (const r of op.resources) f.set(r, end);
      search(d, f, Math.max(makespan, end));
    }
  }
  search(new Map(), new Map(), 0);
  return best;
}

test('bounded exact branch-and-bound agrees with independent exhaustive serial order oracle', () => {
  let seed = 0x3d02a;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  for (let trial = 0; trial < 80; trial++) {
    const ops = Array.from({ length: 5 }, (_, i): EventDrivenOperation => ({
      id: String(i),
      durationCycles: 1 + random(5),
      resources: random(3) === 0 ? ['a', 'b'] : [random(2) === 0 ? 'a' : 'b'],
      dependencies: Array.from({ length: i }, (_, j) => String(j)).filter(() => random(4) === 0),
      priority: random(5),
    }));
    const r = solveExactEventSchedule({ operations: ops, maxNodes: 10000 }),
      reference = exhaustiveOptimum(ops);
    assert.equal(r.status, 'proven-optimal');
    assert.equal(r.schedule.makespanCycles, reference);
    assert.equal(verifyEventDrivenSchedule(ops, r.schedule).valid, true);
  }
  assert.equal(solveExactEventSchedule({ operations: [], maxNodes: 1 }).schedule.makespanCycles, 0);
  assert.throws(() => solveExactEventSchedule({ operations: improvement, maxNodes: 0 }), /budget/);
  assert.throws(
    () =>
      solveExactEventSchedule({
        operations: Array.from({ length: 13 }, (_, i) => ({
          id: String(i),
          durationCycles: 1,
          resources: ['q'],
        })),
        maxNodes: 10,
      }),
    /dimensions/,
  );
  assert.equal(scheduleEventDrivenOperations(improvement).makespanCycles, 11);
});
