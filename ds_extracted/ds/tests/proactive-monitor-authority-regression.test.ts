import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { StateMonitor } from '../src/proactive-intelligence/monitor.js';
const add = (m: StateMonitor, type: string) =>
  m.observe({ type, source: 'fixture', severity: 'info', data: { nested: { weight: 1 } } });
test('lazy dead prefix never consumes the live capacity twice', () => {
  const m = new StateMonitor({ maxBufferSize: 3 });
  for (const t of ['a', 'b', 'c', 'd', 'e']) {
    add(m, t);
    assert.equal(m.getStatistics().live, Math.min('abcde'.indexOf(t) + 1, 3));
  }
  assert.deepEqual(
    m.getEvents().map((e) => e.type),
    ['c', 'd', 'e'],
  );
});
test('retention and recent window use monotonic time and expire on a quiescent read', (t) => {
  let elapsed = 0,
    wall = Date.now();
  t.mock.method(performance, 'now', () => elapsed);
  t.mock.method(Date, 'now', () => wall);
  const m = new StateMonitor({ retentionMs: 100 });
  add(m, 'a');
  elapsed += 10;
  wall += 10_000_000;
  add(m, 'b');
  assert.equal(m.getStatistics().live, 2);
  assert.equal(m.getStatistics().recent, 2);
  elapsed += 90;
  wall -= 20_000_000;
  assert.deepEqual(
    m.getEvents().map((e) => e.type),
    ['b'],
  );
  elapsed += 10;
  assert.equal(m.getStatistics().live, 0);
  assert.equal(m.getStatistics().recent, 0);
  assert.equal(m.getLatestEventByType('a')?.type, 'a'); // separate latest index is intentionally retained.
});
test('returned and observed event data cannot mutate the authoritative counters, timestamps, or IDs', () => {
  const m = new StateMonitor();
  let observed: string | undefined;
  m.on('event', (e) => {
    e.type = 'forged';
    e.timestamp.setTime(0);
    e.data.nested.weight = 999;
    throw new Error('observer');
  });
  m.on('event', (e) => {
    observed = e.type;
  });
  const nested = { weight: 1 },
    event = m.observe({
      type: 'constructor',
      source: 's',
      severity: 'critical',
      data: { nested },
      id: 'fake',
      timestamp: new Date(0),
    } as never);
  nested.weight = 88;
  event.type = 'caller';
  event.timestamp.setTime(0);
  assert.notEqual(event.id, 'fake');
  assert.equal(observed, 'constructor');
  const result = m.getEvents()[0]!;
  assert.equal(result.type, 'constructor');
  assert.ok(result.timestamp.getTime() > 0);
  assert.deepEqual(result.data.nested, { weight: 1 });
  assert.equal(m.getStatistics().byType['constructor'], 1);
  assert.equal(m.getStatistics().critical, 1);
  result.type = 'mutated';
  assert.equal(m.getLatestEventByType('constructor')?.type, 'constructor');
});
test('invalid nonfinite capacity or fractional event limit fails before buffering', () => {
  assert.throws(() => new StateMonitor({ maxBufferSize: 1.5 }), /maxBufferSize/);
  assert.throws(() => new StateMonitor({ retentionMs: Infinity }), /retentionMs/);
});
test('prototype event labels remain ordinary own serialization keys', () => {
  const m = new StateMonitor();
  add(m, '__proto__');
  add(m, 'constructor');
  add(m, '__proto__');
  const s = m.getStatistics();
  assert.equal(Object.hasOwn(s.byType, '__proto__'), true);
  assert.equal(s.byType['__proto__'], 2);
  assert.equal(s.byType.constructor, 1);
});
