import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFixedIntervalConflictQubo,
  type FixedIntervalConflictQuboRequest,
} from '../src/research/fixed-interval-conflict-qubo.js';
import { optimizeFixedIntervalEligibleAssignment } from '../src/research/fixed-interval-eligible-assignment.js';
const resources = ['a', 'b'];
const base = { resources, maxPairChecks: 10000, maxConflicts: 10000 };
test('optional interval QUBO exact local deletion penalties force every ground state feasible without one-hot constant', () => {
  let seed = 65;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 24; k++) {
    const tasks = Array.from({ length: 4 }, (_, j) => {
      const start = draw(4);
      return {
        id: String(j),
        start,
        end: start + 1 + draw(3),
        eligible: resources
          .filter(() => draw(3) !== 0)
          .map((resource) => ({ resource, value: draw(13) - 4 })),
      };
    });
    const r: FixedIntervalConflictQuboRequest = { ...base, tasks };
    const c = compileFixedIntervalConflictQubo(r).certificate!;
    const exact = optimizeFixedIntervalEligibleAssignment({
      ...r,
      maxStates: 10000,
      maxTransitions: 10000,
    });
    let min: bigint | null = null;
    let invalidGround = false;
    for (let s = 0; s < 2 ** c.variables.length; s++) {
      const selected = c.variables.filter((v) => (s & (1 << v.i)) !== 0);
      let energy = selected.reduce((a, v) => a + BigInt(v.linearCoefficient), 0n);
      let invalid = false;
      for (const e of c.conflicts)
        if ((s & (1 << e.i)) !== 0 && (s & (1 << e.j)) !== 0) energy += BigInt(e.coefficient);
      for (const [i, a] of selected.entries())
        for (const b of selected.slice(i + 1))
          if (
            a.taskId === b.taskId ||
            (a.resource === b.resource && a.start < b.end && b.start < a.end)
          )
            invalid = true;
      if (min === null || energy < min) {
        min = energy;
        invalidGround = invalid;
      } else if (energy === min) invalidGround ||= invalid;
    }
    assert.equal(invalidGround, false);
    assert.equal((-min!).toString(), exact.certificate?.objectiveValue);
  }
});
test('local edge penalty handles negative weights, exact safe-integer boundary, and withholds on budget exhaustion', () => {
  const tasks = [
    {
      id: 'x',
      start: 0,
      end: 2,
      eligible: [
        { resource: 'a', value: Number.MAX_SAFE_INTEGER },
        { resource: 'b', value: Number.MAX_SAFE_INTEGER },
      ],
    },
    { id: 'y', start: 1, end: 3, eligible: [{ resource: 'a', value: -3 }] },
  ];
  const r = { ...base, tasks };
  const c = compileFixedIntervalConflictQubo(r).certificate!;
  assert.equal(c.uniformSufficientPenalty, '9007199254740992');
  assert.deepEqual(
    c.conflicts.map((e) => e.coefficient),
    ['9007199254740992', '0'],
  );
  assert.equal(
    compileFixedIntervalConflictQubo({ ...r, maxPairChecks: 1 }).status,
    'budget-exhausted',
  );
  assert.equal(compileFixedIntervalConflictQubo({ ...r, maxConflicts: 1 }).certificate, null);
});

test('pair-conflict compiler explicitly rejects restrictive global concurrency rather than dropping it', () => {
  const tasks = [
    { id: 'a', start: 0, end: 2, eligible: [{ resource: 'a', value: 3 }] },
    { id: 'b', start: 0, end: 2, eligible: [{ resource: 'b', value: 5 }] },
  ];
  assert.throws(
    () => compileFixedIntervalConflictQubo({ ...base, tasks, maxConcurrent: 1 }),
    /restrictive global/,
  );
  assert.equal(
    compileFixedIntervalConflictQubo({ ...base, tasks, maxConcurrent: 2 }).status,
    'certified-exact',
  );
});
