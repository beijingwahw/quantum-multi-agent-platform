import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeDecoderSporadicPartition,
  type DecoderSporadicPartitionRequest,
} from '../src/research/decoder-sporadic-partition.js';
const contexts = Array.from({ length: 3 }, (_, i) => ({
  id: String(i),
  minimumInterarrivalTicks: 8,
  relativeDeadlineTicks: 2,
}));
const service = (id: string, cost: number) => ({
  id,
  activeResourceUnits: cost,
  compatible: contexts.map((c) => ({ contextId: c.id, serviceTicks: 1 })),
});
const r: DecoderSporadicPartitionRequest = {
  contexts,
  services: [service('a', 1), service('b', 2)],
  proofBudget: { maxHorizonTicks: 100, maxCriticalEvents: 100, maxWork: 1000 },
  maxSearchNodes: 100,
  maxTotalProofWork: 100000,
};
test('exact compatible service census finds two certified lanes when one overloaded lane cannot meet deadlines', () => {
  const e = optimizeDecoderSporadicPartition(r);
  assert.equal(e.status, 'minimum-resource-certified-partition');
  assert.equal(e.optimum?.resources, 3);
  assert.equal(e.optimum?.activeServices, 2);
  assert.equal(e.completePartitions, 8);
  assert.equal(e.certifiedPartitions, 6);
  assert.ok(
    e.optimum?.allocation.every(
      (s) => s.certificate.status === 'sufficient-nonpreemptive-admission',
    ),
  );
});
test('explicit compatibility and bounded search do not masquerade as impossibility or a complete optimum', () => {
  assert.equal(
    optimizeDecoderSporadicPartition({ ...r, services: [service('a', 1)] }).status,
    'no-certified-partition',
  );
  assert.equal(
    optimizeDecoderSporadicPartition({ ...r, maxSearchNodes: 1 }).status,
    'search-budget-exhausted',
  );
  assert.equal(
    optimizeDecoderSporadicPartition({ ...r, maxTotalProofWork: 1 }).status,
    'search-budget-exhausted',
  );
  assert.throws(
    () =>
      optimizeDecoderSporadicPartition({
        ...r,
        services: [{ ...service('a', 1), compatible: [{ contextId: 'missing', serviceTicks: 1 }] }],
      }),
    /compatibility/,
  );
});
