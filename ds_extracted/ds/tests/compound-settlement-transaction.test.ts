import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CompoundBrain } from '../src/core/compound-brain.js';
import { CompoundBrainSimulator } from '../src/core/compound-brain-simulator.js';
const agent = {
  id: 'a',
  capabilities: ['x'],
  trueCost: 0,
  trueQuality: { x: 0 },
  credentialQuality: { x: 0.9 },
  capacity: 2,
};
test('parallel assignments share admitted capital rather than gaining learning from earlier settlement in the same batch', () => {
  const brain = new CompoundBrain().registerAgent(agent);
  const sim = new CompoundBrainSimulator(brain, { simAlpha: 1, simBeta: 100, seed: 42 });
  const r = sim.simulateBatch([
    { capability: 'x', value: 10 },
    { capability: 'x', value: 10 },
  ]);
  assert.equal(r.settlements.length, 2);
  assert.deepEqual(
    r.settlements.map((x) => x.capitalAtAssignment),
    [0, 0],
  );
  assert.deepEqual(
    r.settlements.map((x) => x.success),
    [false, false],
  );
  assert.equal(brain.getState().settledCount, 2);
});
test('calibration failure leaves welfare, observations and ledgers unchanged; retry counts once', () => {
  const brain = new CompoundBrain({ minCalibrationAttempts: 1 }).registerAgent(agent);
  const a = brain.allocateBatch([{ capability: 'x', value: 10 }]).assignments[0]!;
  const internals = brain as unknown as { fitGrid: (x: unknown) => unknown };
  const saved = internals.fitGrid;
  internals.fitGrid = () => {
    throw Error('calibration fault');
  };
  assert.throws(() => brain.settle(a.taskId, true), /calibration fault/);
  const state = brain.getState();
  assert.equal(state.settledCount, 0);
  assert.equal(state.netWelfare, 0);
  assert.equal(state.openTasks, 1);
  assert.equal(state.agents[0]!.capital.x, undefined);
  internals.fitGrid = saved;
  assert.equal(brain.settle(a.taskId, true), true);
  assert.equal(brain.getState().settledCount, 1);
  assert.equal(brain.getState().netWelfare, 10);
});
test('malformed nonboolean settlement never commits a successful observation', () => {
  const brain = new CompoundBrain().registerAgent(agent);
  const a = brain.allocateBatch([{ capability: 'x', value: 10 }]).assignments[0]!;
  assert.throws(() => brain.settle(a.taskId, 'false' as never), /Boolean/);
  assert.equal(brain.getState().openTasks, 1);
  assert.equal(brain.getState().settledCount, 0);
});
