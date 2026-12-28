import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QpuElapsedDeadline } from '../src/core/qpu/qpu-elapsed-deadline.js';
test('fractional remaining time is conservatively converted to integer transport budgets', () => {
  let time = 0.25;
  const d = new QpuElapsedDeadline(1000, () => time, 'test');
  time = 100.75;
  assert.equal(d.remaining(), 899);
  time = 999.5;
  assert.throws(() => d.remaining(), /timed out/);
});
test('invalid or regressing custom clocks fail closed', () => {
  let time = 2;
  const d = new QpuElapsedDeadline(1000, () => time, 'test');
  time = 1;
  assert.throws(() => d.remaining(), /invalid monotonic clock/);
  assert.throws(() => new QpuElapsedDeadline(1000, () => NaN, 'test'), /invalid elapsed budget/);
});
