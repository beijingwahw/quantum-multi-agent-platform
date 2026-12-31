import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { DynamicLoopDeadlineAdaptivePolicyRequest } from '../src/research/dynamic-loop-deadline-adaptive-policy.js';
import { certifyDynamicLoopDeadlineMixedRobustAdaptive } from '../src/research/dynamic-loop-deadline-mixed-robust-adaptive.js';
import { verifyDynamicLoopDeadlineMixedRobustAdaptive } from '../src/research/dynamic-loop-deadline-mixed-robust-adaptive-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('private mixture of opposing lookup policies certifies 1/2 fixed scenario success versus deterministic zero', () => {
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
  const p = certifyDynamicLoopDeadlineMixedRobustAdaptive(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.deterministicProof.certificate.maximumWorstScenarioSuccess, f(0));
  assert.deepEqual(p.certificate.maximumWorstScenarioSuccess, f(1, 2));
  assert.deepEqual(
    p.certificate.privateLookupMixture.map((x) => x.weight),
    [f(1, 2), f(1, 2)],
  );
  assert.equal(p.certificate.minimumSuccessEstablishedInEveryDeclaredScenario, true);
  assert.equal(
    verifyDynamicLoopDeadlineMixedRobustAdaptive(r, p).status,
    'verified-optimal-finite-scenario-mixed-robust-adaptive-deadline',
  );
  assert.equal(
    verifyDynamicLoopDeadlineMixedRobustAdaptive(r, {
      ...p,
      certificate: { ...p.certificate, maximumWorstScenarioSuccess: f(3, 4) },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    certifyDynamicLoopDeadlineMixedRobustAdaptive({ ...r, maximumBasisWork: 1 }).status,
    'mixed-robust-adaptive-basis-work-withheld',
  );
});
