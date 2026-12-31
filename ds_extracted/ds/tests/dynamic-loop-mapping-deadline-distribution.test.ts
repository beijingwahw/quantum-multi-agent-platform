import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDynamicLoopMappingDeadlineDistribution } from '../src/research/dynamic-loop-mapping-deadline-distribution.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const model = {
  qubits: 1,
  edges: [],
  exitLayout: [0],
  initial: [{ representativeId: 'a', probability: f(1) }],
  representatives: [
    {
      id: 'a',
      layout: [0],
      bodySwaps: 1,
      outcomes: [
        {
          id: 'exit',
          probability: f(1, 2),
          bodyOutputLayout: [0],
          nextRepresentativeId: null,
          repair: [],
        },
        {
          id: 'again',
          probability: f(1, 2),
          bodyOutputLayout: [0],
          nextRepresentativeId: 'a',
          repair: [],
        },
      ],
    },
  ],
  maxRationalBits: 128,
};
const r = {
  model,
  maximumIterations: 3,
  maximumSwaps: 2,
  maxActiveStates: 128,
  maxOutcomeTransitions: 128,
};
test('exact geometric loop joint success, overflow and unfinished masses are disjoint', () => {
  const p = certifyDynamicLoopMappingDeadlineDistribution(r);
  assert.equal(p.status, 'certified-dynamic-loop-deadline-swap-distribution');
  assert.deepEqual(p.certificate?.exitWithinDeadlineAndSwapBudget, f(3, 4));
  assert.deepEqual(p.certificate?.overflowSwapBudget, f(1, 4));
  assert.deepEqual(p.certificate?.unfinishedWithinSwapBudget, f(0));
  const q = certifyDynamicLoopMappingDeadlineDistribution({
    ...r,
    maximumIterations: 2,
    maximumSwaps: 10,
  });
  assert.deepEqual(q.certificate?.exitWithinDeadlineAndSwapBudget, f(3, 4));
  assert.deepEqual(q.certificate?.unfinishedWithinSwapBudget, f(1, 4));
});
