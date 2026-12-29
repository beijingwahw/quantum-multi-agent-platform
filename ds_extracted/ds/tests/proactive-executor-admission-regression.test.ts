import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { ActionExecutor } from '../src/proactive-intelligence/executor.js';
import type { Action, ActionExecution } from '../src/proactive-intelligence/types.js';
const notification = (): Action => ({
  type: 'notification',
  name: 'notice',
  parameters: { title: 'safe', message: 'safe' },
});
test('a harmless observer cannot mutate an admitted notification into a policy-blocked custom action', async () => {
  const e = new ActionExecutor({ allowedActions: ['notification'], blockedActions: ['custom'] });
  let blockedRuns = 0;
  const caller = notification();
  e.on('action_started', (x: ActionExecution) => {
    x.action.type = 'custom';
    x.action.parameters.handler = () => {
      blockedRuns++;
    };
    caller.type = 'custom';
    caller.parameters.handler = () => {
      blockedRuns++;
    };
  });
  const r = await e.executeAction('rule', caller);
  assert.equal(blockedRuns, 0);
  assert.equal(r.status, 'completed');
  assert.equal(r.action.type, 'notification');
  assert.equal(e.getExecutionHistory()[0]!.action.type, 'notification');
});
test('policy arrays and returned config snapshots cannot rewrite admitted allowed/blocked lists', async () => {
  const blocked = ['custom'],
    e = new ActionExecutor({ blockedActions: blocked });
  blocked.length = 0;
  e.getConfig().blockedActions.length = 0;
  let called = 0;
  const r = await e.executeAction('r', {
    type: 'custom',
    name: 'blocked',
    parameters: {
      handler: () => {
        called++;
      },
    },
  });
  assert.equal(r.status, 'rejected');
  assert.equal(called, 0);
  assert.deepEqual(e.getConfig().blockedActions, ['custom']);
});
test('throwing or mutating observers do not leak running entries, falsify terminal status, or suppress later listeners', async () => {
  const e = new ActionExecutor();
  let seen = 0;
  e.on('action_started', () => {
    throw new Error('bad observer');
  });
  e.on('action_started', () => {
    seen++;
  });
  e.on('action_completed', (x: ActionExecution) => {
    x.status = 'failed';
    x.action.parameters.message = 'forged';
  });
  const r = await e.executeAction('r', notification());
  assert.equal(seen, 1);
  assert.equal(r.status, 'completed');
  assert.equal(e.getRunningExecutions().length, 0);
  r.status = 'failed';
  r.action.parameters.message = 'mutated';
  const h = e.getExecutionHistory()[0]!;
  assert.equal(h.status, 'completed');
  assert.equal(h.action.parameters.message, 'safe');
  h.status = 'failed';
  assert.equal(e.getExecutionHistory()[0]!.status, 'completed');
});
test('elapsed measurement and policy domain validation remain independent of mutable wall time', async (t) => {
  let elapsed = 100;
  t.mock.method(performance, 'now', () => elapsed);
  const e = new ActionExecutor();
  const r = await e.executeAction('r', {
    type: 'custom',
    name: 'timed',
    parameters: {
      handler: () => {
        elapsed += 37;
        return 'ok';
      },
    },
  });
  assert.equal(r.durationMs, 37);
  assert.throws(() => new ActionExecutor({ maxConcurrentActions: NaN }), /concurrent/i);
  assert.throws(() => e.updateConfig({ actionTimeoutMs: Infinity }), /timeout/i);
  const rejected = await e.executeAction('r', { ...notification(), timeout: NaN });
  assert.equal(rejected.status, 'rejected');
});
test('each observer receives independent terminal evidence and cancellation before dispatch cannot execute', async () => {
  const e = new ActionExecutor();
  let status: string | undefined,
    calls = 0;
  e.on('action_completed', (x: ActionExecution) => {
    x.status = 'failed';
    x.action.parameters.message = 'tampered';
  });
  e.on('action_completed', (x: ActionExecution) => {
    status = x.status;
  });
  const r = await e.executeAction('r', notification());
  assert.equal(status, 'completed');
  assert.equal(r.status, 'completed');
  const cancel = new ActionExecutor();
  cancel.on('action_started', (x: ActionExecution) => cancel.cancelExecution(x.id));
  const stopped = await cancel.executeAction('r', {
    type: 'custom',
    name: 'cancelled',
    parameters: {
      handler: () => {
        calls++;
      },
    },
  });
  assert.equal(stopped.status, 'failed');
  assert.equal(calls, 0);
  assert.equal(cancel.getExecutionHistory().length, 1);
});
