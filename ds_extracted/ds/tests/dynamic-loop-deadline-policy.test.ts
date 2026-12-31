import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeDynamicLoopDeadlinePolicy,
  type DynamicLoopDeadlinePolicyRequest,
} from '../src/research/dynamic-loop-deadline-policy.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const r: DynamicLoopDeadlinePolicyRequest = {
  qubits: 2,
  edges: [[0, 1]],
  exitLayout: [0, 1],
  initial: [{ representativeId: 'A', probability: f(1) }],
  maxRationalBits: 128,
  representatives: [
    {
      id: 'A',
      layout: [0, 1],
      bodySwaps: 0,
      outcomes: [
        {
          id: 'continue',
          probability: f(1),
          bodyOutputLayout: [0, 1],
          disposition: 'continue',
          alternatives: [
            { id: 'stay', nextRepresentativeId: 'A', repair: [] },
            { id: 'move', nextRepresentativeId: 'B', repair: [[0, 1]] },
          ],
        },
      ],
    },
    {
      id: 'B',
      layout: [1, 0],
      bodySwaps: 0,
      outcomes: [
        {
          id: 'exit',
          probability: f(1),
          bodyOutputLayout: [1, 0],
          disposition: 'exit',
          alternatives: [{ id: 'repair', nextRepresentativeId: null, repair: [[0, 1]] }],
        },
      ],
    },
  ],
  maxPolicies: 2,
  maxTotalOutcomeTransitions: 200,
  maximumIterations: 2,
  maximumSwaps: 2,
  maxActiveStatesPerPolicy: 100,
  maxOutcomeTransitionsPerPolicy: 100,
  minimumJointSuccess: f(1, 2),
};
test('exact finite deadline objective selects absorbing relocation instead of locally free infinite loop', () => {
  const p = optimizeDynamicLoopDeadlinePolicy(r);
  assert.equal(p.status, 'certified-optimal-dynamic-loop-deadline-policy');
  assert.deepEqual(p.certificate?.selectedAlternativeIndices, [1, 0]);
  assert.deepEqual(p.certificate?.maximumJointSuccess, f(1));
  assert.equal(p.certificate?.minimumSuccessEstablished, true);
  const q = optimizeDynamicLoopDeadlinePolicy({ ...r, maximumSwaps: 1 });
  assert.deepEqual(q.certificate?.maximumJointSuccess, f(0));
  assert.equal(q.certificate?.minimumSuccessEstablished, false);
});
