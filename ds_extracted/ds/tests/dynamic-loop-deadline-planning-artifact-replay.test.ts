import { compileDynamicLoopDeadlinePlanningArtifact } from '../src/core/qpu/dynamic-loop-deadline-planning-artifact.js';
import { verifyDynamicLoopDeadlinePlanningArtifact } from '../src/core/qpu/dynamic-loop-deadline-planning-artifact-replay.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type DynamicLoopDeadlineRobustPolicyRequest } from '../src/research/dynamic-loop-deadline-robust-policy.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) }),
  initial = [{ representativeId: 'A', probability: f(1) }];
const r: DynamicLoopDeadlineRobustPolicyRequest = {
  base: {
    qubits: 3,
    edges: [
      [0, 1],
      [1, 2],
    ],
    exitLayout: [0, 1, 2],
    initial,
    maxRationalBits: 128,
    representatives: [
      {
        id: 'A',
        layout: [0, 1, 2],
        bodySwaps: 0,
        outcomes: [
          {
            id: 'continue',
            probability: f(1),
            bodyOutputLayout: [0, 1, 2],
            disposition: 'continue',
            alternatives: [
              { id: 'B', nextRepresentativeId: 'B', repair: [[0, 1]] },
              { id: 'C', nextRepresentativeId: 'C', repair: [[1, 2]] },
            ],
          },
        ],
      },
      {
        id: 'B',
        layout: [1, 0, 2],
        bodySwaps: 0,
        outcomes: [
          {
            id: 'exit',
            probability: f(1),
            bodyOutputLayout: [1, 0, 2],
            disposition: 'exit',
            alternatives: [{ id: 'exit-B', nextRepresentativeId: null, repair: [[0, 1]] }],
          },
          {
            id: 'again',
            probability: f(0),
            bodyOutputLayout: [1, 0, 2],
            disposition: 'continue',
            alternatives: [{ id: 'stay-B', nextRepresentativeId: 'B', repair: [] }],
          },
        ],
      },
      {
        id: 'C',
        layout: [0, 2, 1],
        bodySwaps: 0,
        outcomes: [
          {
            id: 'exit',
            probability: f(1, 2),
            bodyOutputLayout: [0, 2, 1],
            disposition: 'exit',
            alternatives: [{ id: 'exit-C', nextRepresentativeId: null, repair: [[1, 2]] }],
          },
          {
            id: 'again',
            probability: f(1, 2),
            bodyOutputLayout: [0, 2, 1],
            disposition: 'continue',
            alternatives: [{ id: 'stay-C', nextRepresentativeId: 'C', repair: [] }],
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
  },
  scenarios: [
    { id: 'B-good', initial, outcomeProbabilities: [[f(1)], [f(1), f(0)], [f(1, 2), f(1, 2)]] },
    { id: 'B-bad', initial, outcomeProbabilities: [[f(1)], [f(0), f(1)], [f(1, 2), f(1, 2)]] },
  ],
  maxScenarioOptions: 2,
  maxTotalWork: 400,
};
test('independent core robust mapping artifact rejects altered repair choice', () => {
  const p = compileDynamicLoopDeadlinePlanningArtifact(r),
    v = verifyDynamicLoopDeadlinePlanningArtifact(r, p);
  assert.equal(v.status, 'verified-dynamic-loop-deadline-planning-artifact');
  assert.deepEqual(v.certificate?.worstDeclaredScenarioJointSuccess, f(1, 2));
  const bad = structuredClone(p);
  bad.certificate!.choices[0]!.alternativeId = 'B';
  assert.equal(verifyDynamicLoopDeadlinePlanningArtifact(r, bad).status, 'proof-mismatch');
});
