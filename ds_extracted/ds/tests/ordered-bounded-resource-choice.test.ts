import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeOrderedBoundedResourceChoices,
  type OrderedBoundedResourceChoiceRequest,
} from '../src/research/ordered-bounded-resource-choice.js';
import { verifyOrderedBoundedResourceChoices } from '../src/research/ordered-bounded-resource-choice-replay.js';
test('seeded finite ordered choice DP agrees with independent complete mixed radix enumeration', () => {
  let seed = 78125;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let k = 0; k < 100; k++) {
    const r: OrderedBoundedResourceChoiceRequest = {
      tasks: Array.from({ length: 1 + (rand() % 5) }, (_, i) => ({
        id: 't' + i,
        choices: Array.from({ length: rand() % 4 }, (_, j) => ({
          id: 'p' + j,
          sourceIndex: 2 * j,
          units: 1 + (rand() % 10),
          costTicks: rand() % 40,
        })),
      })),
      maximumTotalUnits: 1 + (rand() % 20),
      maximumConcurrentTasks: 1 + (rand() % 5),
      maximumStates: 1000,
      maximumTransitions: 10000,
    };
    const p = optimizeOrderedBoundedResourceChoices(r);
    assert.ok(p.certificate);
    assert.equal(
      verifyOrderedBoundedResourceChoices(r, p, 10000).status,
      'verified-ordered-bounded-resource-choices',
    );
    const bad = structuredClone(p);
    bad.certificate.totalUnits++;
    assert.equal(verifyOrderedBoundedResourceChoices(r, bad, 10000).status, 'proof-mismatch');
  }
});
