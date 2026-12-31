import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileFixedIntervalGlobalCapacityQubo } from '../src/research/fixed-interval-global-capacity-qubo.js';
import { optimizeFixedIntervalEligibleAssignment } from '../src/research/fixed-interval-eligible-assignment.js';
const r = {
  resources: ['a', 'b'],
  tasks: [
    { id: 'A', start: 0, end: 3, eligible: [{ resource: 'a', value: 7 }] },
    { id: 'B', start: 1, end: 2, eligible: [{ resource: 'b', value: 8 }] },
    { id: 'C', start: 2, end: 3, eligible: [{ resource: 'b', value: 9 }] },
  ],
  maxConcurrent: 1,
  maxPairChecks: 1000,
  maxConflicts: 1000,
  maxExpandedVariables: 20,
  maxExpandedTerms: 1000,
  maxBuildWork: 10000,
  maxStates: 1000,
  maxTransitions: 1000,
};
function exhaustive(request: typeof r) {
  const p = compileFixedIntervalGlobalCapacityQubo(request);
  assert.equal(p.status, 'certified-exact');
  const c = p.certificate;
  const reference = optimizeFixedIntervalEligibleAssignment(request);
  assert.equal(c.modelDigest, reference.certificate?.modelDigest);
  let best: bigint | null = null,
    invalid = false;
  for (let mask = 0; mask < 2 ** c.expandedVariables; mask++) {
    const bit = (i: number) => (mask & (1 << i)) !== 0;
    const value =
      BigInt(c.constant) +
      c.linear.reduce((s, x, i) => s + (bit(i) ? BigInt(x) : 0n), 0n) +
      c.quadratic.reduce((s, e) => s + (bit(e.i) && bit(e.j) ? BigInt(e.coefficient) : 0n), 0n);
    const selected = c.baseVariables.filter((x) => bit(x.i));
    const bad =
      selected.some(
        (a) =>
          selected.filter((b) => b.start <= a.start && a.start < b.end).length >
          request.maxConcurrent,
      ) ||
      selected.some((a, i) =>
        selected
          .slice(i + 1)
          .some(
            (b) =>
              a.taskId === b.taskId ||
              (a.resource === b.resource && a.start < b.end && b.start < a.end),
          ),
      );
    if (best === null || value < best) {
      best = value;
      invalid = bad;
    } else if (value === best) invalid ||= bad;
  }
  assert.equal(invalid, false);
  assert.equal((-best!).toString(), reference.certificate?.objectiveValue);
  return c;
}
test('global bounded slack QUBO exact ground states respect higher-order concurrent capacity', () => {
  const c = exhaustive(r);
  assert.equal(c.expandedVariables, 5);
  assert.equal(c.constraints.length, 2);
  assert.equal(c.globalPenalty, '10');
  assert.equal(
    compileFixedIntervalGlobalCapacityQubo({ ...r, maxExpandedVariables: 4 }).status,
    'expanded-variable-budget-exhausted',
  );
  exhaustive({ ...r, maxConcurrent: 0 });
});
test('degree-three global cap two requires slack rather than pair conflicts and matches independent exact ground census', () => {
  const tasks = Array.from({ length: 3 }, (_, i) => ({
    id: String(i),
    start: 0,
    end: 2,
    eligible: [{ resource: String(i), value: i + 1 }],
  }));
  const c = exhaustive({ ...r, resources: ['0', '1', '2'], tasks, maxConcurrent: 2 });
  assert.equal(c.baseConflicts.length, 0);
  assert.equal(c.constraints.length, 1);
  assert.equal(c.expandedVariables, 5);
});
