import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateEventScheduleGap,
  eventScheduleProblemDigest,
  scheduleEventDrivenOperations,
  type EventDrivenOperation,
} from '../src/research/event-driven-scheduling.js';
test('resource head/work/tail subset tightens precedence-only bound and proves feasible optimum', () => {
  const ops: EventDrivenOperation[] = [
    { id: 'early', durationCycles: 1, resources: ['shared'] },
    { id: 'pre-b', durationCycles: 5, resources: ['pre-b'] },
    { id: 'pre-c', durationCycles: 5, resources: ['pre-c'] },
    { id: 'b', durationCycles: 4, resources: ['shared'], dependencies: ['pre-b'] },
    { id: 'c', durationCycles: 4, resources: ['shared'], dependencies: ['pre-c'] },
    { id: 'tail-b', durationCycles: 5, resources: ['tail-b'], dependencies: ['b'] },
    { id: 'tail-c', durationCycles: 5, resources: ['tail-c'], dependencies: ['c'] },
  ];
  const schedule = scheduleEventDrivenOperations(ops),
    proof = evaluateEventScheduleGap(ops, schedule);
  assert.equal(proof.status, 'proven-optimal');
  assert.equal(proof.precedenceLowerBoundCycles, '14');
  assert.equal(proof.lowerBoundCycles, '18');
  assert.deepEqual(proof.strongestResourceBound, {
    resource: 'shared',
    lowerBoundCycles: '18',
    subsetOperationIds: ['b', 'c'],
    earliestStartCycles: '5',
    mandatoryWorkCycles: '8',
    minimumSuccessorCycles: '5',
  });
  const delayed = {
    makespanCycles: schedule.makespanCycles + 1,
    scheduled: schedule.scheduled.map((op) => ({
      ...op,
      startCycle: op.startCycle + 1,
      endCycle: op.endCycle + 1,
    })),
  };
  const gap = evaluateEventScheduleGap(ops, delayed);
  assert.equal(gap.status, 'feasible-gap');
  assert.equal(gap.absoluteGapCycles, '1');
  assert.equal(gap.relativeGapToLowerBound, 1 / 18);
  assert.throws(
    () => evaluateEventScheduleGap(ops, { ...schedule, makespanCycles: 0 }),
    /makespan-mismatch/,
  );
  assert.equal(
    evaluateEventScheduleGap([], scheduleEventDrivenOperations([])).status,
    'proven-optimal',
  );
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
test('independent exhaustive order enumeration checks lower bounds on small resource DAGs', () => {
  let seed = 0x3d02a;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed % n;
  };
  let nonoptimal = 0,
    proven = 0;
  for (let trial = 0; trial < 80; trial++) {
    const ops = Array.from({ length: 5 }, (_, i): EventDrivenOperation => ({
      id: String(i),
      durationCycles: 1 + random(5),
      resources: random(3) === 0 ? ['a', 'b'] : [random(2) === 0 ? 'a' : 'b'],
      dependencies: Array.from({ length: i }, (_, j) => String(j)).filter(() => random(4) === 0),
      priority: random(5),
    }));
    const optimum = exhaustiveOptimum(ops),
      proof = evaluateEventScheduleGap(ops, scheduleEventDrivenOperations(ops));
    assert.ok(Number(proof.lowerBoundCycles) <= optimum, JSON.stringify({ ops, optimum, proof }));
    assert.ok(optimum <= proof.makespanCycles);
    if (proof.status === 'proven-optimal') {
      proven++;
      assert.equal(proof.makespanCycles, optimum);
    }
    if (optimum < proof.makespanCycles) {
      nonoptimal++;
      assert.equal(proof.status, 'feasible-gap');
    }
  }
  assert.ok(proven > 0);
  assert.ok(nonoptimal > 0);
});

test('canonical operation identity matches the independently implemented Python MILP model', () => {
  const ops: EventDrivenOperation[] = [
    { id: '星🛰', durationCycles: 2, resources: ['u', '\u007f'] },
    { id: '🛰', durationCycles: 3, resources: ['\u007f', 'u'] },
    { id: '东', durationCycles: 4, resources: ['x'], dependencies: ['星🛰'] },
    { id: '\uE000', durationCycles: 1, resources: ['\u{1F680}'] },
  ];
  const digest = eventScheduleProblemDigest(ops);
  assert.equal(digest, '2cf73cf6aee90a6684db775caa77e22e20b42ff702d3fb3d7513ceddf1ac442a');
  assert.equal(
    eventScheduleProblemDigest(
      ops.map((op) => ({ ...op, resources: [...op.resources].reverse(), priority: 3 })).reverse(),
    ),
    digest,
  );
  assert.notEqual(
    eventScheduleProblemDigest(ops.map((op, i) => (i === 0 ? { ...op, durationCycles: 3 } : op))),
    digest,
  );
  assert.throws(() => eventScheduleProblemDigest([ops[0]!, ops[0]!]), /unique/);
});
