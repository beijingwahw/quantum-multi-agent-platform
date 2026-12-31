import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BatchVCGScheduler } from '../src/core/batch-vcg-scheduler.js';
import { GrowthMarketScheduler } from '../src/core/growth-market-scheduler.js';
function spec(id: string, capability: string, quality: number) {
  return {
    id,
    capabilities: [capability],
    trueCost: 1,
    trueQuality: { [capability]: 1 },
    credentialQuality: { [capability]: quality },
    capacity: 1,
  };
}
test('distinct agent/capability tuples containing NUL never share memoized market values', () => {
  const s = new BatchVCGScheduler()
    .register(spec('x\0y', 'z', 0.9))
    .register(spec('x', 'y\0z', 0.6));
  const r = s.allocateBatch(['z', 'y\0z']);
  assert.equal(r.welfare, 13);
  assert.equal(r.totalPayment, 15);
  assert.equal(r.payments['x\0y'], 9);
  assert.equal(r.payments.x, 6);
});
test('__proto__ is an ordinary own payment label across exact, affine and myopic allocation', () => {
  for (const method of ['allocateBatch', 'allocateAffineBatch', 'allocateMyopic'] as const) {
    const s = new BatchVCGScheduler().register(spec('__proto__', 'x', 0.9)),
      r = s[method](['x']);
    assert.equal(r.totalPayment, 9);
    assert.equal(r.welfare, 8);
    assert.ok(Object.hasOwn(r.payments, '__proto__'));
    assert.equal(r.payments['__proto__'], 9);
    assert.equal(Object.getPrototypeOf(r.payments), Object.prototype);
    assert.equal(r.assignments[0]?.paymentShare, 9);
  }
});
test('missing inherited-name credential falls back to public prior rather than discarding the task', () => {
  const s = new BatchVCGScheduler().register({
    ...spec('a', 'constructor', 0.9),
    credentialQuality: {},
    trueQuality: {},
  });
  const r = s.simulateBatch(['constructor']);
  assert.equal(r.allocation.welfare, 4);
  assert.equal(r.allocation.totalPayment, 5);
  assert.equal(r.settlements[0]?.success, false);
  const g = new GrowthMarketScheduler().register({
    id: 'a',
    capabilities: ['constructor'],
    trueCost: 1,
    trueQuality: {},
  });
  assert.equal(g.simulateTask('constructor')?.success, false);
});
test('an inherited-name non-winner has zero utility and malformed own quality cannot silently produce NaN', () => {
  const s = new BatchVCGScheduler()
    .register(spec('winner', 'x', 1))
    .register({ ...spec('constructor', 'x', 0.5), trueCost: 100 });
  const result = s.measureMisreportGain(['x'], 'constructor', [0, 1]);
  assert.ok(result.details.every((d) => d.utility === 0));
  const bad = new BatchVCGScheduler().register({
    ...spec('a', 'x', 0.9),
    credentialQuality: { x: NaN },
  });
  assert.throws(() => bad.allocateBatch(['x']), /quality probability/);
});

import { CompoundBrain } from '../src/core/compound-brain.js';
import { CompoundBrainSimulator } from '../src/core/compound-brain-simulator.js';
import { allocateWithReserve, reserveOfCapability } from '../src/core/reserve-price-vcg.js';
import { DEFAULT_BATCH_CONFIG } from '../src/core/batch-vcg-scheduler.js';

test('compound growth and quality caches preserve separator-containing tuple identity and prototype payment labels', () => {
  const config = { growthDiscount: 0, exploreCoefficient: 0 };
  const b = new CompoundBrain(config)
    .registerAgent(spec('x|y', 'z', 0.9))
    .registerAgent(spec('x', 'y|z', 0.6));
  const r = b.allocateBatch([
    { capability: 'z', value: 10 },
    { capability: 'y|z', value: 10 },
  ]);
  assert.equal(r.welfareCurrent, 13);
  assert.equal(r.totalPayment, 15);
  assert.deepEqual(
    r.assignments.map((a) => a.estQuality),
    [0.9, 0.6],
  );
  const proto = new CompoundBrain(config)
    .registerAgent(spec('__proto__', 'x', 0.9))
    .allocateBatch([{ capability: 'x', value: 10 }]);
  assert.equal(proto.totalPayment, 9);
  assert.ok(Object.hasOwn(proto.payments, '__proto__'));
  assert.equal(proto.assignments[0]?.payment, 9);
});
test('reserve lookup and payments honor only own labels; simulator capital is not inherited', () => {
  assert.equal(reserveOfCapability({ default: 1, perCapability: {} }, 'constructor'), 1);
  const a = {
    id: '__proto__',
    capabilities: ['constructor'],
    capacity: 1,
    record: {
      spec: { trueCost: 1, credentialQuality: { constructor: 0.9 } },
      attempts: new Map<string, number>(),
      successes: new Map<string, number>(),
      capital: new Map<string, number>(),
    },
  };
  const r = allocateWithReserve([a], ['constructor'], DEFAULT_BATCH_CONFIG, {
    default: 1,
    perCapability: {},
  });
  assert.equal(r.totalPayment, 9);
  assert.ok(Object.hasOwn(r.payments, '__proto__'));
  assert.equal(r.assignments[0]?.paymentShare, 9);
  const brain = new CompoundBrain({
    growthDiscount: 0,
    exploreCoefficient: 0,
    priorWeight: 0,
  }).registerAgent({
    id: 'a',
    capabilities: ['constructor'],
    trueCost: 1,
    trueQuality: {},
    credentialQuality: {},
  });
  const sim = new CompoundBrainSimulator(brain, { simAlpha: 0.2, simBeta: 0.2, seed: 1 });
  const result = sim.simulateBatch([{ capability: 'constructor', value: 10 }]);
  assert.equal(result.settlements[0]?.capitalAtAssignment, 0);
  assert.equal(result.allocation.assignments[0]?.estQuality, 0.5);
});
