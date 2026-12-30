import assert from 'node:assert/strict';
import { test } from 'node:test';
import { propagateJobShopResourceOrders } from '../src/core/job-shop-resource-propagation.js';
import { verifyJobShopPropagationProof } from '../src/research/job-shop-propagation-proof-replay.js';
import type { JobShopOperation } from '../src/core/job-shop-windows.js';
test('independent forced-order replay rejects a forged reverse inequality and authenticates sound preprocessing only', () => {
  const operations: JobShopOperation[] = [
    { id: 'P', resource: 'x', duration: 2 },
    { id: 'A', resource: 'm', duration: 2, after: ['P'] },
    { id: 'B', resource: 'm', duration: 2 },
    { id: 'Q', resource: 'y', duration: 2, after: ['B'] },
  ];
  const claimed = propagateJobShopResourceOrders(operations, 4, 1000);
  assert.equal(
    verifyJobShopPropagationProof({ operations, horizon: 4, claimed, maxReplayWork: 10000 }).status,
    'verified-sound-preprocessing-only',
  );
  const altered = {
    ...claimed,
    forcedOrders: [{ ...claimed.forcedOrders[0]!, forbiddenReverseEarliestFinish: 99 }],
  };
  assert.equal(
    verifyJobShopPropagationProof({
      operations,
      horizon: 4,
      claimed: altered,
      maxReplayWork: 10000,
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    verifyJobShopPropagationProof({ operations, horizon: 4, claimed, maxReplayWork: 1 }).status,
    'replay-work-exhausted',
  );
});
test('independent energetic-overload proof replay rejects exaggerated forced overlap', () => {
  const operations: JobShopOperation[] = [
    { id: 'P', resource: 'x', duration: 1 },
    ...['A', 'B', 'C'].map((id) => ({ id, resource: 'm', duration: 2, after: ['P'] })),
    { id: 'Q', resource: 'x', duration: 1, after: ['A', 'B', 'C'] },
  ];
  const claimed = propagateJobShopResourceOrders(operations, 6, 1000);
  assert.equal(
    verifyJobShopPropagationProof({ operations, horizon: 6, claimed, maxReplayWork: 10000 }).status,
    'verified-infeasible-proof',
  );
  assert.ok(claimed.proof?.kind === 'energetic-overload');
  const altered = {
    ...claimed,
    proof: {
      ...claimed.proof,
      minimumRequiredWork: 7,
      contributions: [
        { id: 'A', work: 3 },
        { id: 'B', work: 2 },
        { id: 'C', work: 2 },
      ],
    },
  };
  assert.equal(
    verifyJobShopPropagationProof({
      operations,
      horizon: 6,
      claimed: altered,
      maxReplayWork: 10000,
    }).status,
    'proof-mismatch',
  );
});
