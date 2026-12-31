import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompoundBrain } from '../src/core/compound-brain.js';
const spec = {
  id: 'a',
  capabilities: ['x'],
  trueCost: 1,
  trueQuality: { x: 0.8 },
  credentialQuality: { x: 0.8 },
  capacity: 2,
};
type Private = {
  caps: Map<string, { valueEwma: number | null; shareEwma: Map<string, number> }>;
  solveWDP: (...args: unknown[]) => unknown;
};
test('a task value getter is read once and invalid values cannot poison the public EWMA', () => {
  const b = new CompoundBrain().registerAgent(spec);
  let reads = 0;
  const a = b.allocateBatch([
    {
      capability: 'x',
      get value() {
        return ++reads === 1 ? 10 : NaN;
      },
    },
  ]);
  assert.equal(a.assignments[0]!.taskValue, 10);
  assert.equal(reads, 1);
  const v = (b as unknown as Private).caps.get('x')!.valueEwma;
  assert.throws(() => b.allocateBatch([{ capability: 'x', value: NaN }]), /task value/i);
  assert.equal((b as unknown as Private).caps.get('x')!.valueEwma, v);
});
test('failed WDP after value staging restores all public allocation state', () => {
  const b = new CompoundBrain().registerAgent(spec),
    p = b as unknown as Private;
  const original = p.solveWDP;
  p.solveWDP = () => {
    throw Error('injected WDP fault');
  };
  assert.throws(() => b.allocateBatch([{ capability: 'x', value: 20 }]), /WDP fault/);
  assert.equal(p.caps.get('x')!.valueEwma, null);
  assert.equal(b.getState().openTasks, 0);
  p.solveWDP = original;
  const a = b.allocateBatch([{ capability: 'x', value: 10 }]);
  assert.equal(a.assignments[0]!.taskId, 'ct-1');
  assert.equal(p.caps.get('x')!.valueEwma, 10);
});
test('one timestamp per batch is acquired before allocation state is committed', () => {
  let reads = 0;
  const b = new CompoundBrain({
    now: () => {
      reads++;
      if (reads === 2) throw Error('second clock read');
      return 1;
    },
  }).registerAgent(spec);
  const a = b.allocateBatch([
    { capability: 'x', value: 10 },
    { capability: 'x', value: 10 },
  ]);
  assert.equal(a.assignments.length, 2);
  assert.equal(reads, 1);
});
