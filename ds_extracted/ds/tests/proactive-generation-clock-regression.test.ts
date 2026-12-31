import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { DecisionEngine } from '../src/proactive-intelligence/decision-engine.js';
import { ProactiveIntelligencePlugin } from '../src/proactive-intelligence/plugin.js';
import type { Action, DecisionContext, Rule } from '../src/proactive-intelligence/types.js';
const action: Action = {
  type: 'notification',
  name: 'notify',
  parameters: { title: 'fixture', message: 'fixture' },
};
const rule = (id: string, cooldown = 0): Rule => ({
  id,
  name: id,
  description: '',
  enabled: true,
  priority: 50,
  cooldown,
  conditions: [],
  actions: [action],
});
const context: DecisionContext = { events: [], currentState: {}, history: [], rules: [] };
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
test('rule cooldown and execution timestamp snapshots cannot be bypassed by wall jumps or Date mutation', async (t) => {
  let elapsed = 100,
    wall = Date.now();
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => elapsed);
  const e = new DecisionEngine(),
    r = rule('cooldown', 100);
  e.addRule(r);
  assert.ok((await e.makeDecision(context)).has(r.id));
  e.getRule(r.id)!.lastExecuted!.setTime(0);
  wall += 50_000;
  elapsed += 20;
  assert.equal((await e.makeDecision(context)).has(r.id), false);
  wall -= 100_000;
  elapsed += 80;
  assert.equal((await e.makeDecision(context)).has(r.id), true);
});
test('imported cooldown timestamp is copied and converted to elapsed authority at admission', async (t) => {
  let elapsed = 500,
    wall = 10000;
  t.mock.method(Date, 'now', () => wall);
  t.mock.method(performance, 'now', () => elapsed);
  const e = new DecisionEngine(),
    date = new Date(wall - 20);
  e.addRule({ ...rule('restored', 100), lastExecuted: date });
  date.setTime(0);
  assert.equal((await e.makeDecision(context)).has('restored'), false);
  elapsed += 80;
  wall -= 5000;
  assert.equal((await e.makeDecision(context)).has('restored'), true);
  assert.throws(
    () => e.addRule({ ...rule('invalid', 100), lastExecuted: new Date(NaN) }),
    /lastExecuted/,
  );
});
test('prototype labels are exact rule IDs, and inherited state fields are not observations', async () => {
  const e = new DecisionEngine();
  e.addRule(rule('__proto__'));
  e.addRule(rule('constructor'));
  e.addRule({
    ...rule('inherited'),
    conditions: [{ type: 'state', field: 'latent', operator: 'equals', value: true }],
  });
  const state: unknown = Object.create({ latent: true });
  const r = await e.makeDecision({ ...context, currentState: state });
  assert.equal(r.has('inherited'), false);
  const metrics = e.getMetrics();
  assert.equal(metrics.rulesTriggered['__proto__'], 1);
  assert.equal(metrics.rulesTriggered.constructor, 1);
});
test('stopped queued generation cannot execute after immediate restart', async () => {
  const p = new ProactiveIntelligencePlugin();
  p.addRule(rule('always'));
  await p.start();
  p.observe({ type: 'old', source: 's', data: {}, severity: 'info' });
  await p.stop();
  await p.start();
  await p.flush();
  assert.equal(p.getExecutor().getExecutionHistory().length, 0);
  p.observe({ type: 'new', source: 's', data: {}, severity: 'info' });
  await p.flush();
  assert.equal(p.getExecutor().getExecutionHistory().length, 1);
  await p.stop();
  p.destroy();
});
test('old awaited decision is discarded after restart even if it resolves later', async (t) => {
  const p = new ProactiveIntelligencePlugin();
  let release: (value: Map<string, Action[]>) => void = () => {
      throw new Error('not reached');
    },
    entered = false;
  t.mock.method(p.getEngine(), 'makeDecision', () => {
    entered = true;
    return new Promise<Map<string, Action[]>>((resolve) => {
      release = resolve;
    });
  });
  await p.start();
  p.observe({ type: 'old', source: 's', data: {}, severity: 'info' });
  await turn();
  assert.equal(entered, true);
  await p.stop();
  await p.start();
  release(new Map([['late', [action]]]));
  await p.flush();
  assert.equal(p.getExecutor().getExecutionHistory().length, 0);
  await p.stop();
  p.destroy();
});
test('new generation owns its own pending market events even when the old callback has not run', async () => {
  const observed: string[] = [];
  const brain = {
    submitTask: (capability: string) => {
      observed.push(capability);
      return null;
    },
    settleTask: () => false,
    getState: () => ({}),
  };
  const p = new ProactiveIntelligencePlugin({ brain });
  await p.start();
  p.observe({ type: 'task_request', source: 's', data: { capability: 'old' }, severity: 'info' });
  await p.stop();
  await p.start();
  p.observe({ type: 'task_request', source: 's', data: { capability: 'new' }, severity: 'info' });
  await p.flush();
  assert.deepEqual(observed, ['new']);
  await p.stop();
  p.destroy();
});
test('flush timeout uses elapsed progress even under a frozen wall clock', async (t) => {
  const p = new ProactiveIntelligencePlugin();
  let elapsed = 0,
    release: () => void = () => {};
  t.mock.method(Date, 'now', () => 1234);
  t.mock.method(performance, 'now', () => (elapsed += 10));
  t.mock.method(
    p.getEngine(),
    'makeDecision',
    () =>
      new Promise<Map<string, Action[]>>((resolve) => {
        release = () => resolve(new Map());
      }),
  );
  await p.start();
  p.observe({ type: 'pending', source: 's', data: {}, severity: 'info' });
  await turn();
  const cleanup = (async () => {
    for (let i = 0; i < 8; i++) await turn();
    release();
  })();
  await assert.rejects(p.flush(20), /timed out/);
  await cleanup;
  await p.flush();
  await assert.rejects(p.flush(NaN), /finite/);
  await p.stop();
  p.destroy();
});
test('global and sticky regular expression conditions are repeatable, not mutable lastIndex state', async () => {
  const e = new DecisionEngine();
  for (const flags of ['g', 'y'])
    e.addRule({
      ...rule(flags),
      conditions: [
        { type: 'state', field: 'text', operator: 'matches', value: new RegExp('^match', flags) },
      ],
    });
  const c = { ...context, currentState: { text: 'match' } };
  assert.equal((await e.makeDecision(c)).size, 2);
  assert.equal((await e.makeDecision(c)).size, 2);
});
test('decision observers and nested caller data cannot alter the admitted dispatch or its audit record', async () => {
  const e = new DecisionEngine(),
    nested = { body: 'original' };
  e.addRule({
    ...rule('snapshot'),
    actions: [{ ...action, parameters: { ...action.parameters, nested } }],
  });
  nested.body = 'caller mutation';
  let second = 0;
  e.on('decision_made', (d: { actions: Map<string, Action[]> }) => {
    d.actions.clear();
    throw new Error('observer');
  });
  e.on('decision_made', (d: { actions: Map<string, Action[]> }) => {
    second = d.actions.size;
  });
  const result = await e.makeDecision(context);
  assert.equal(second, 1);
  assert.equal(result.size, 1);
  assert.deepEqual(result.get('snapshot')![0]!.parameters.nested, { body: 'original' });
  result.get('snapshot')![0]!.parameters.nested = { body: 'changed' };
  const history = e.getDecisionHistory()[0]!;
  assert.deepEqual(history.actions[0]![1][0]!.parameters.nested, { body: 'original' });
  history.actions[0]![1].length = 0;
  assert.equal(e.getDecisionHistory()[0]!.actions[0]![1].length, 1);
});

test('absent event metadata falls back to own payload while explicit null remains distinct', async () => {
  const e = new DecisionEngine();
  e.addRule({
    ...rule('payload'),
    conditions: [{ type: 'event', field: 'sample.value', operator: 'equals', value: 7 }],
  });
  e.addRule({
    ...rule('explicit-null'),
    conditions: [{ type: 'event', field: 'sample.source', operator: 'equals', value: null }],
  });
  const event = {
    id: 'event',
    type: 'sample',
    source: null as unknown as string,
    timestamp: new Date(),
    severity: 'info' as const,
    data: { value: 7, source: 'payload' },
  };
  const a = await e.makeDecision({ ...context, events: [event] });
  assert.equal(a.has('payload'), true);
  assert.equal(a.has('explicit-null'), true);
});
