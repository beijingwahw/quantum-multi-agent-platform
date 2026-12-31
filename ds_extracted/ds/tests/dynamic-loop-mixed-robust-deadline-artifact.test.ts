import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DynamicLoopDeadlineAdaptivePolicyRequest } from '../src/research/dynamic-loop-deadline-adaptive-policy.js';
import { compileDynamicLoopMixedRobustDeadlineArtifact } from '../src/core/qpu/dynamic-loop-mixed-robust-deadline-artifact.js';
import { verifyDynamicLoopMixedRobustDeadlineArtifact } from '../src/core/qpu/dynamic-loop-mixed-robust-deadline-artifact-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('mixed robust artifact partitions two exact tickets and rejects altered interval', () => {
  const reps: DynamicLoopDeadlineAdaptivePolicyRequest['model']['representatives'] = [
      {
        id: 'A',
        layout: [0, 1, 2],
        bodySwaps: 0,
        outcomes: [
          {
            id: 'route',
            probability: f(1),
            bodyOutputLayout: [0, 1, 2],
            disposition: 'continue',
            alternatives: [
              { id: 'B', nextRepresentativeId: 'B', repair: [[1, 2]] },
              { id: 'C', nextRepresentativeId: 'C', repair: [[0, 2]] },
            ],
          },
        ],
      },
      {
        id: 'B',
        layout: [0, 2, 1],
        bodySwaps: 0,
        outcomes: [
          {
            id: 'exit',
            probability: f(1),
            bodyOutputLayout: [0, 2, 1],
            disposition: 'exit',
            alternatives: [{ id: 'end', nextRepresentativeId: null, repair: [[1, 2]] }],
          },
          {
            id: 'retry',
            probability: f(0),
            bodyOutputLayout: [0, 2, 1],
            disposition: 'continue',
            alternatives: [{ id: 'stay', nextRepresentativeId: 'B', repair: [] }],
          },
        ],
      },
      {
        id: 'C',
        layout: [2, 1, 0],
        bodySwaps: 0,
        outcomes: [
          {
            id: 'exit',
            probability: f(0),
            bodyOutputLayout: [2, 1, 0],
            disposition: 'exit',
            alternatives: [{ id: 'end', nextRepresentativeId: null, repair: [[0, 2]] }],
          },
          {
            id: 'retry',
            probability: f(1),
            bodyOutputLayout: [2, 1, 0],
            disposition: 'continue',
            alternatives: [{ id: 'stay', nextRepresentativeId: 'C', repair: [] }],
          },
        ],
      },
    ],
    initial = [{ representativeId: 'A', probability: f(1) }],
    model: DynamicLoopDeadlineAdaptivePolicyRequest['model'] = {
      qubits: 3,
      edges: [
        [0, 1],
        [0, 2],
        [1, 2],
      ],
      exitLayout: [0, 1, 2],
      initial,
      maxRationalBits: 128,
      representatives: reps,
    },
    r = {
      deterministic: {
        adaptive: {
          model,
          maximumIterations: 2,
          maximumSwaps: 2,
          maxBellmanStates: 100,
          maxAlternativeChecks: 1000,
        },
        scenarios: [
          { id: 'B-success', initial, outcomeProbabilities: [[f(1)], [f(1), f(0)], [f(0), f(1)]] },
          { id: 'C-success', initial, outcomeProbabilities: [[f(1)], [f(0), f(1)], [f(1), f(0)]] },
        ],
        minimumWorstScenarioSuccess: f(1, 2),
        maximumPolicies: 100,
        maximumEvaluationWork: 10000,
      },
      maximumBasisWork: 10000,
    };

  const request = { mixed: r, maximumTicketBits: 8, maximumActionRows: 100 };
  const p = compileDynamicLoopMixedRobustDeadlineArtifact(request);
  assert.ok(p.certificate);
  assert.equal(p.certificate.ticketPopulation, '2');
  assert.deepEqual(
    p.certificate.policies.map((x) => [x.ticketStartInclusive, x.ticketEndExclusive]),
    [
      ['0', '1'],
      ['1', '2'],
    ],
  );
  assert.equal(
    verifyDynamicLoopMixedRobustDeadlineArtifact(request, p).status,
    'verified-mixed-robust-deadline-artifact',
  );
  const row = p.certificate.policies[0]!;
  assert.equal(
    verifyDynamicLoopMixedRobustDeadlineArtifact(request, {
      ...p,
      certificate: {
        ...p.certificate,
        policies: [{ ...row, ticketEndExclusive: '2' }, ...p.certificate.policies.slice(1)],
      },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    compileDynamicLoopMixedRobustDeadlineArtifact({ ...request, maximumTicketBits: 1 }).status,
    'mixed-robust-core-ticket-cap-withheld',
  );
  assert.equal(
    compileDynamicLoopMixedRobustDeadlineArtifact({ ...request, maximumActionRows: 1 }).status,
    'mixed-robust-core-action-cap-withheld',
  );
});
