import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GrowthMarketScheduler } from '../src/core/growth-market-scheduler.js';
const spec = { id: 'a', capabilities: ['x'], trueCost: 1, trueQuality: { x: 0.8 } };
test('invalid scalar growth result rejects before any settlement mutates', () => {
  const s = new GrowthMarketScheduler({ reputationAlpha: NaN }).register(spec);
  const a = s.submitTask('x')!;
  assert.throws(() => s.completeTask(a.taskId, true), /settlement ledger/i);
  assert.equal(s.getOpenTaskCount(), 1);
  assert.equal(s.getSettledCount(), 0);
  assert.equal(s.getSnapshot()[0]!.totalAttempts, 0);
});
test('simulation with invalid declared learning/calibration leaves no orphan reservation', () => {
  const s = new GrowthMarketScheduler({ learningRate: -1 }).register(spec);
  assert.throws(() => s.simulateTask('x'), /learning/i);
  assert.equal(s.getOpenTaskCount(), 0);
  assert.equal(s.getSettledCount(), 0);
  const t = new GrowthMarketScheduler().register({ ...spec, trueQuality: { x: NaN } });
  assert.throws(() => t.simulateTask('x'), /quality probability/);
  assert.equal(t.getOpenTaskCount(), 0);
});
