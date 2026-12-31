import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeDynamicLoopDeadlinePolicy,
  type DynamicLoopDeadlinePolicyRequest,
} from '../src/research/dynamic-loop-deadline-policy.js';
import { verifyDynamicLoopDeadlinePolicy } from '../src/research/dynamic-loop-deadline-policy-replay.js';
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
test('independent policy product replay rejects forged selected finite deadline success', () => {
  const p = optimizeDynamicLoopDeadlinePolicy(r),
    v = verifyDynamicLoopDeadlinePolicy(r, p);
  assert.equal(v.status, 'verified-optimal-dynamic-loop-deadline-policy', JSON.stringify(v));
  assert.deepEqual(v.certificate?.selectedAlternativeIndices, [1, 0]);
  const bad = structuredClone(p);
  bad.certificate!.maximumJointSuccess.numerator = '2';
  assert.equal(verifyDynamicLoopDeadlinePolicy(r, bad).status, 'proof-mismatch');
});
