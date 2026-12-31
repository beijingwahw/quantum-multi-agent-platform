import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BatchVCGScheduler } from '../src/core/batch-vcg-scheduler.js';
const make = () =>
  new BatchVCGScheduler({ seed: 17 })
    .register({
      id: 'a',
      capabilities: ['x', 'y'],
      trueCost: 1.2,
      trueQuality: { x: 0.8, y: 0.6 },
      capacity: 2,
    })
    .register({
      id: 'b',
      capabilities: ['x'],
      trueCost: 0.5,
      trueQuality: { x: 0.6 },
      capacity: 1,
    });
test('entry-local WDP manifest never survives settlement, registration, or reused mutable capability list', () => {
  const a = make(),
    b = make(),
    tasks = ['x', 'y', 'x'];
  for (let i = 0; i < 8; i++) {
    tasks.splice(0, tasks.length, ...(i % 2 ? ['y', 'y', 'x'] : ['x', 'y', 'x']));
    if (i === 4) {
      const agent = {
        id: 'c',
        capabilities: ['y'],
        trueCost: 0.8,
        trueQuality: { y: 0.9 },
        capacity: 2,
      };
      a.register(agent);
      b.register(agent);
    }
    const budget = 4 + i / 5,
      first = a.simulateBatch(tasks, { budget }),
      second = b.simulateBatch([...tasks], { budget });
    assert.deepEqual(first, second);
  }
});
