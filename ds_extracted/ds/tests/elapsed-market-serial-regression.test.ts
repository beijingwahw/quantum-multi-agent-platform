import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { GrowthMarketScheduler } from '../src/core/growth-market-scheduler.js';
import {
  annealSolveSubspaceAsync,
  buildSubspaceModel,
  serialAnnealEvolve,
  serialAnnealEvolveAsync,
} from '../src/core/subspace-optimizer.js';
const market = () =>
  new GrowthMarketScheduler({ staleTaskTtlMs: 100 }).register({
    id: 'a',
    capabilities: ['research', 'coding'],
    trueCost: 1,
    trueQuality: { research: 0.8, coding: 0.5 },
  });
test('market TTL follows elapsed time rather than forward or backward wall jumps', (t) => {
  let wall = 1000,
    elapsed = 100;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => elapsed);
  const s = market(),
    live = s.submitTask('research')!;
  wall += 10_000;
  elapsed += 10;
  const live2 = s.submitTask('research')!;
  assert.doesNotThrow(() => s.completeTask(live.taskId, true));
  wall -= 20_000;
  elapsed += 101;
  s.submitTask('research');
  assert.throws(() => s.completeTask(live2.taskId, true), /Task not found/);
});
test('caller-side mutation of a returned market assignment cannot redirect settlement credit', () => {
  const s = market(),
    a = s.submitTask('research')!;
  a.capability = 'coding';
  a.winnerId = 'other';
  a.payment = -999;
  s.completeTask(a.taskId, true);
  const [snapshot] = s.getSnapshot();
  assert.equal(snapshot!.dominant, 'research');
  assert.equal(snapshot!.capital.research, 1);
  assert.equal(snapshot!.capital.coding, undefined);
});
const model = () =>
  buildSubspaceModel({
    taskIds: ['t'],
    agentIds: ['a', 'b'],
    weights: [[1, 0.25]],
    ineligible: [[false, false]],
    couplings: new Map(),
    penaltyOneHot: 0,
    penaltyCapacity: 0,
  })!;
test('asynchronous serial annealing yields under frozen wall clock and preserves exact amplitudes', async (t) => {
  let elapsed = 0;
  t.mock.method(Date, 'now', () => 1000);
  t.mock.method(performance, 'now', () => (elapsed += 5));
  const m = model(),
    energies = new Float64Array(m.energies),
    sync = serialAnnealEvolve(m, energies, 1, 4);
  let yielded = false;
  setImmediate(() => {
    yielded = true;
  });
  const result = await serialAnnealEvolveAsync(m, energies, 1, 4);
  assert.equal(yielded, true);
  assert.deepEqual(result, sync);
});
test('serial fallback rejects cancellation at the first yielded step rather than finishing the trajectory', async (t) => {
  let elapsed = 0,
    clockReads = 0;
  t.mock.method(Date, 'now', () => 1000);
  t.mock.method(performance, 'now', () => {
    clockReads++;
    return (elapsed += 5);
  });
  const m = model(),
    controller = new AbortController();
  setImmediate(() => controller.abort());
  await assert.rejects(serialAnnealEvolveAsync(m, m.energies, 1, 100, controller.signal), {
    name: 'AbortError',
  });
  assert.ok(clockReads < 10, 'cancellation must not execute remaining step sequence');
});
test('growth agent registration freezes the admitted identity and capabilities from caller mutation', () => {
  const spec = { id: 'a', capabilities: ['research'], trueCost: 1, trueQuality: { research: 0.8 } };
  const s = new GrowthMarketScheduler().register(spec);
  spec.id = 'invalid';
  spec.capabilities.push('coding');
  spec.trueCost = 999;
  assert.equal(s.submitTask('coding'), null);
  const r = s.simulateTask('research');
  assert.ok(r);
  assert.equal(r.winnerId, 'a');
  assert.equal(r.actualCost, 1);
});

test('the async solver forwards the caller abort signal to the small serial fallback', async (t) => {
  let elapsed = 0,
    clockReads = 0;
  t.mock.method(Date, 'now', () => 1000);
  t.mock.method(performance, 'now', () => {
    clockReads++;
    return (elapsed += 5);
  });
  const m = model(),
    controller = new AbortController();
  setImmediate(() => controller.abort());
  await assert.rejects(
    annealSolveSubspaceAsync(m, { anneal: { tau: 1, steps: 100 }, signal: controller.signal }),
    { name: 'AbortError' },
  );
  assert.ok(clockReads < 10);
});
test('invalid or regressing monotonic market clocks cannot evict another task', (t) => {
  let elapsed = 100;
  t.mock.method(performance, 'now', () => elapsed);
  const s = market(),
    a = s.submitTask('research')!;
  elapsed = NaN;
  assert.throws(() => s.submitTask('research'), /Invalid monotonic/);
  elapsed = 90;
  assert.throws(() => s.submitTask('research'), /Invalid monotonic/);
  elapsed = 110;
  assert.doesNotThrow(() => s.completeTask(a.taskId, true));
});
