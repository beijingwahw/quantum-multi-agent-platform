import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DynamicLoopDeadlineAdaptivePolicyRequest } from '../src/research/dynamic-loop-deadline-adaptive-policy.js';
import { certifyDynamicLoopDeadlineRobustAdaptive } from '../src/research/dynamic-loop-deadline-robust-adaptive.js';
import { verifyDynamicLoopDeadlineRobustAdaptive } from '../src/research/dynamic-loop-deadline-robust-adaptive-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const reps: DynamicLoopDeadlineAdaptivePolicyRequest['model']['representatives'] = [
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
          { id: 'fast', nextRepresentativeId: 'B', repair: [[1, 2]] },
          { id: 'slow', nextRepresentativeId: 'C', repair: [[0, 2]] },
        ],
      },
    ],
  },
  {
    id: 'D',
    layout: [1, 0, 2],
    bodySwaps: 0,
    outcomes: [
      {
        id: 'continue',
        probability: f(1),
        bodyOutputLayout: [1, 0, 2],
        disposition: 'continue',
        alternatives: [{ id: 'toA', nextRepresentativeId: 'A', repair: [[0, 1]] }],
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
        probability: f(1, 2),
        bodyOutputLayout: [0, 2, 1],
        disposition: 'exit',
        alternatives: [{ id: 'end', nextRepresentativeId: null, repair: [] }],
      },
      {
        id: 'fail',
        probability: f(1, 2),
        bodyOutputLayout: [0, 2, 1],
        disposition: 'continue',
        alternatives: [{ id: 'toF', nextRepresentativeId: 'F', repair: [[0, 2]] }],
      },
    ],
  },
  {
    id: 'C',
    layout: [2, 1, 0],
    bodySwaps: 0,
    outcomes: [
      {
        id: 'continue',
        probability: f(1),
        bodyOutputLayout: [2, 1, 0],
        disposition: 'continue',
        alternatives: [{ id: 'toE', nextRepresentativeId: 'E', repair: [[1, 2]] }],
      },
    ],
  },
  {
    id: 'E',
    layout: [1, 2, 0],
    bodySwaps: 0,
    outcomes: [
      {
        id: 'exit',
        probability: f(1),
        bodyOutputLayout: [1, 2, 0],
        disposition: 'exit',
        alternatives: [{ id: 'end', nextRepresentativeId: null, repair: [[0, 1]] }],
      },
    ],
  },
  {
    id: 'F',
    layout: [2, 0, 1],
    bodySwaps: 0,
    outcomes: [
      {
        id: 'again',
        probability: f(1),
        bodyOutputLayout: [2, 0, 1],
        disposition: 'continue',
        alternatives: [{ id: 'stay', nextRepresentativeId: 'F', repair: [] }],
      },
    ],
  },
];
const model: DynamicLoopDeadlineAdaptivePolicyRequest['model'] = {
  qubits: 3,
  edges: [
    [0, 1],
    [0, 2],
    [1, 2],
  ],
  exitLayout: [0, 2, 1],
  initial: [
    { representativeId: 'A', probability: f(1, 2) },
    { representativeId: 'D', probability: f(1, 2) },
  ],
  maxRationalBits: 128,
  representatives: reps,
};

test('forward scenario mass replay verifies exact robust adaptive policy maximin and rejects modified guarantee', () => {
  const adaptive = {
      model,
      maximumIterations: 3,
      maximumSwaps: 10,
      maxBellmanStates: 1000,
      maxAlternativeChecks: 10000,
    },
    scenarios = [
      {
        id: 'nominal',
        initial: model.initial,
        outcomeProbabilities: reps.map((x) => x.outcomes.map((o) => o.probability)),
      },
      {
        id: 'lower',
        initial: model.initial,
        outcomeProbabilities: reps.map((x) =>
          x.id === 'B' ? [f(1, 4), f(3, 4)] : x.outcomes.map((o) => o.probability),
        ),
      },
    ],
    r = {
      adaptive,
      scenarios,
      minimumWorstScenarioSuccess: f(5, 8),
      maximumPolicies: 100,
      maximumEvaluationWork: 10000,
    },
    p = certifyDynamicLoopDeadlineRobustAdaptive(r);
  assert.equal(
    verifyDynamicLoopDeadlineRobustAdaptive(r, p).status,
    'verified-optimal-finite-scenario-robust-adaptive-deadline',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyDynamicLoopDeadlineRobustAdaptive(r, {
      ...p,
      certificate: { ...p.certificate, maximumWorstScenarioSuccess: f(1) },
    }).status,
    'proof-mismatch',
  );
});
