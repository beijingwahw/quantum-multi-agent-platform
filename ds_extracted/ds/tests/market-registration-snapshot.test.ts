import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GrowthMarketScheduler } from '../src/core/growth-market-scheduler.js';
import { BatchVCGScheduler } from '../src/core/batch-vcg-scheduler.js';
import { CompoundBrain } from '../src/core/compound-brain.js';
const base = {
  id: 'a',
  capabilities: ['x'],
  trueCost: 1,
  trueQuality: { x: 0.8 },
  credentialQuality: { x: 0.8 },
  capacity: 1,
};
test('admitted registration reads identity once rather than mismatching map key and agent identity', () => {
  for (const kind of ['growth', 'batch', 'compound']) {
    let calls = 0;
    const spec = {
      ...base,
      get id() {
        return ++calls === 1 ? 'a' : 'different';
      },
    };
    if (kind === 'growth') {
      const s = new GrowthMarketScheduler().register(spec);
      assert.equal(s.submitTask('x')!.winnerId, 'a');
    } else if (kind === 'batch') {
      const s = new BatchVCGScheduler().register(spec);
      assert.equal(s.allocateBatch(['x']).assignments[0]!.agentId, 'a');
    } else {
      const s = new CompoundBrain().registerAgent(spec);
      assert.equal(s.allocateBatch([{ capability: 'x', value: 10 }]).assignments[0]!.agentId, 'a');
    }
    assert.equal(calls, 1);
  }
});
test('growth public credentials are admitted as an independent snapshot', () => {
  const a = { ...base, credentialQuality: { x: 0.9 } },
    b = { ...base, id: 'b', credentialQuality: { x: 0.1 } };
  const s = new GrowthMarketScheduler().register(a).register(b);
  a.credentialQuality.x = 0.1;
  b.credentialQuality.x = 0.9;
  assert.equal(s.submitTask('x')!.winnerId, 'a');
});
test('reentrant registration cannot overwrite an already admitted agent', () => {
  const s = new BatchVCGScheduler();
  const outer = {
    ...base,
    get trueQuality() {
      s.register({ ...base, trueCost: 2 });
      return { x: 0.9 };
    },
  };
  assert.throws(() => s.register(outer), /already registered/);
  assert.equal(s.simulateBatch(['x']).settlements[0]!.actualCost, 2);
});
