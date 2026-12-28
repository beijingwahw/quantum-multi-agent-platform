import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  liftCoarseSlotSchedule,
  verifyCoarseSlotLift,
  type CoarseSlotLiftRequest,
} from '../src/research/coarse-slot-lift.js';
const fixture: CoarseSlotLiftRequest = {
  contextId: 'lift',
  slotCapacity: [1, 2, 1, 1],
  tasks: [
    { id: 'a', releaseSlot: 0, deadlineSlot: 4, workUnits: 2 },
    { id: 'b', releaseSlot: 1, deadlineSlot: 4, workUnits: 2 },
  ],
  buckets: [
    { id: 'early', startSlot: 0, endSlot: 2 },
    { id: 'late', startSlot: 2, endSlot: 4 },
  ],
  allocations: [
    { taskId: 'a', bucketId: 'early', units: 1 },
    { taskId: 'a', bucketId: 'late', units: 1 },
    { taskId: 'b', bucketId: 'early', units: 1 },
    { taskId: 'b', bucketId: 'late', units: 1 },
  ],
};
test('constructs integral fine slots preserving every coarse task count and time-varying slot capacity', () => {
  const r = liftCoarseSlotSchedule(fixture);
  assert.equal(r.status, 'feasible');
  assert.equal(verifyCoarseSlotLift(fixture, r), true);
  assert.equal(r.cutWitness, null);
  assert.equal(r.quantumAdvantageClaimAllowed, false);
  const used = new Array<number>(4).fill(0);
  for (const w of r.fineAssignments!) {
    const t = fixture.tasks.find((t) => t.id === w.taskId)!;
    assert.equal(w.slots.length, t.workUnits);
    assert.equal(new Set(w.slots).size, w.slots.length);
    for (const s of w.slots) {
      assert.ok(s >= t.releaseSlot && s < t.deadlineSlot);
      used[s]!++;
    }
    assert.equal(w.slots.filter((s) => s < 2).length, 1);
  }
  used.forEach((count, s) => assert.ok(count <= fixture.slotCapacity[s]!));
  const reversed = liftCoarseSlotSchedule({
    ...fixture,
    tasks: [...fixture.tasks].reverse(),
    allocations: [...fixture.allocations].reverse(),
  });
  assert.equal(reversed.modelDigest, r.modelDigest);
  assert.deepEqual(reversed.fineAssignments, r.fineAssignments);
});
test('bucket and individual-window checks pass but shared availability yields certified Hall cut', () => {
  const q: CoarseSlotLiftRequest = {
    contextId: 'hall',
    slotCapacity: [1, 1, 1],
    tasks: [
      { id: 'a', releaseSlot: 0, deadlineSlot: 1, workUnits: 1 },
      { id: 'b', releaseSlot: 0, deadlineSlot: 1, workUnits: 1 },
    ],
    buckets: [{ id: 'all', startSlot: 0, endSlot: 3 }],
    allocations: [
      { taskId: 'a', bucketId: 'all', units: 1 },
      { taskId: 'b', bucketId: 'all', units: 1 },
    ],
  };
  const r = liftCoarseSlotSchedule(q);
  assert.equal(r.status, 'fine-infeasible');
  assert.equal(verifyCoarseSlotLift(q, r), true);
  assert.equal(r.fineAssignments, null);
  const cut = r.cutWitness!;
  assert.equal(cut.requiredUnits, 2);
  assert.equal(cut.maxFlowUnits, 1);
  assert.equal(cut.cutCapacity, 1);
  assert.equal(cut.deficit, 1);
  // Independent capacity of the reported cut: unreachable task source edges,
  // eligible reachability edges crossing out, and reachable slot sink edges.
  const taskSet = new Set(cut.reachableTaskIds),
    slots = new Set(cut.reachableSlots);
  let capacity = 0;
  for (const t of q.tasks) {
    if (!taskSet.has(t.id)) capacity += t.workUnits;
    else for (let s = t.releaseSlot; s < t.deadlineSlot; s++) if (!slots.has(s)) capacity++;
  }
  for (const s of slots) capacity += q.slotCapacity[s]!;
  assert.equal(capacity, cut.cutCapacity);
  assert.ok(capacity < cut.requiredUnits);
  assert.equal(verifyCoarseSlotLift(q, { ...r, cutWitness: { ...cut, cutCapacity: 0 } }), false);
  assert.equal(
    verifyCoarseSlotLift(q, {
      ...r,
      cutWitness: {
        ...cut,
        partialAssignments: cut.partialAssignments.map((a) => ({ ...a, slots: [] })),
      },
    }),
    false,
  );
});
test('rejects inconsistent coarse quantities, malformed partition and exhausted search budget', () => {
  const a = liftCoarseSlotSchedule({ ...fixture, allocations: fixture.allocations.slice(1) });
  assert.equal(a.status, 'coarse-infeasible');
  assert.match(a.reason!, /work conservation/);
  const b = liftCoarseSlotSchedule({ ...fixture, maxWork: 1 });
  assert.equal(b.status, 'budget-exhausted');
  assert.equal(b.fineAssignments, null);
  assert.equal(b.cutWitness, null);
  assert.throws(
    () =>
      liftCoarseSlotSchedule({
        ...fixture,
        buckets: [{ id: 'gap', startSlot: 1, endSlot: 4 }],
        allocations: [],
      }),
    /contiguous/,
  );
  assert.throws(
    () =>
      liftCoarseSlotSchedule({
        ...fixture,
        allocations: [...fixture.allocations.slice(0, 3), fixture.allocations[0]!],
      }),
    /Duplicate/,
  );
});
function brute(q: CoarseSlotLiftRequest): boolean {
  const capacity = q.slotCapacity.slice();
  const tasks = q.tasks;
  const counts = new Map(q.allocations.map((a) => [`${a.taskId}:${a.bucketId}`, a.units]));
  function visit(i: number): boolean {
    if (i === tasks.length) return true;
    const t = tasks[i]!;
    for (let state = 0; state < 2 ** q.slotCapacity.length; state++) {
      const chosen = Array.from({ length: q.slotCapacity.length }, (_, s) => s).filter(
        (s) => state & (1 << s),
      );
      if (
        chosen.length !== t.workUnits ||
        chosen.some((s) => s < t.releaseSlot || s >= t.deadlineSlot || capacity[s]! === 0)
      )
        continue;
      if (
        q.buckets.some(
          (b) =>
            chosen.filter((s) => s >= b.startSlot && s < b.endSlot).length !==
            (counts.get(`${t.id}:${b.id}`) ?? 0),
        )
      )
        continue;
      chosen.forEach((s) => {
        capacity[s]!--;
      });
      if (visit(i + 1)) return true;
      chosen.forEach((s) => {
        capacity[s]!++;
      });
    }
    return false;
  }
  return visit(0);
}
test('80 seeded small coarse lifts agree with independent exhaustive fine-slot search', () => {
  let state = 0x90839;
  const rng = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
  for (let i = 0; i < 80; i++) {
    const capacity = Array.from({ length: 4 }, () => rng(3));
    const tasks = Array.from({ length: 3 }, (_, j) => {
      const releaseSlot = rng(4),
        deadlineSlot = releaseSlot + 1 + rng(4 - releaseSlot);
      return { id: String(j), releaseSlot, deadlineSlot, workUnits: 1 };
    });
    const q: CoarseSlotLiftRequest = {
      ...fixture,
      contextId: String(i),
      slotCapacity: capacity,
      tasks,
      allocations: tasks.map((t) => ({
        taskId: t.id,
        bucketId: t.releaseSlot + rng(t.deadlineSlot - t.releaseSlot) < 2 ? 'early' : 'late',
        units: 1,
      })),
    };
    const r = liftCoarseSlotSchedule(q);
    assert.notEqual(r.status, 'budget-exhausted');
    assert.equal(r.status === 'feasible', brute(q), `seed ${i}`);
    assert.equal(verifyCoarseSlotLift(q, r), true);
  }
});
