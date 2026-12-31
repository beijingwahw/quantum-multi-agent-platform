import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BatchVCGScheduler, type BatchAllocation } from '../src/core/batch-vcg-scheduler.js';
const scheduler = () =>
  new BatchVCGScheduler().register({
    id: 'a',
    capabilities: ['x', 'y'],
    trueCost: 1,
    trueQuality: { x: 0.8, y: 0.8 },
    capacity: 2,
  });
test('reentrant result getter cannot settle a stale allocation or erase its replacement', () => {
  const s = scheduler(),
    old = s.allocateBatch(['x']);
  let replacement: BatchAllocation | undefined;
  const row = {
    get taskId() {
      replacement = s.allocateBatch(['y']);
      return old.assignments[0]!.taskId;
    },
    success: true,
  };
  assert.throws(() => s.settleBatch([row]), /changed during settlement admission/);
  assert.equal(s.getSettledCount(), 0);
  s.settleBatch(replacement!.assignments.map((a) => ({ taskId: a.taskId, success: true })));
  assert.equal(s.getSettledCount(), 1);
  assert.equal(s.getSnapshot()[0]!.attempts.y, 1);
  assert.equal(s.getSnapshot()[0]!.attempts.x, undefined);
});
test('nested settlement cannot cause duplicate or partial outer ledger mutation', () => {
  const s = scheduler(),
    a = s.allocateBatch(['x', 'x']);
  const rows = a.assignments.map((x) => ({ taskId: x.taskId, success: true }));
  const r = {
    taskId: rows[0]!.taskId,
    get success() {
      s.settleBatch(rows);
      return true;
    },
  };
  assert.throws(() => s.settleBatch([r, rows[1]!]), /changed during settlement admission/);
  assert.equal(s.getSettledCount(), 2);
  assert.equal(s.getSnapshot()[0]!.attempts.x, 2);
});
test('late invalid numeric ledger leaves all admitted results uncommitted', () => {
  const s = new BatchVCGScheduler({ reputationAlpha: Number.NaN }).register({
    id: 'a',
    capabilities: ['x'],
    trueCost: 1,
    trueQuality: { x: 0.8 },
    capacity: 2,
  });
  const a = s.allocateBatch(['x', 'x']),
    rows = a.assignments.map((x) => ({ taskId: x.taskId, success: true }));
  assert.throws(() => s.settleBatch(rows), /settlement ledger/i);
  assert.equal(s.getSettledCount(), 0);
  assert.equal(s.getSnapshot()[0]!.attempts.x, undefined);
});
