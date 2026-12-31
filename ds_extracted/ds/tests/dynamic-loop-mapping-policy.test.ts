import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeDynamicLoopMappingPolicy,
  type DynamicLoopMappingPolicyRequest,
} from '../src/research/dynamic-loop-mapping-policy.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const request: DynamicLoopMappingPolicyRequest = {
  qubits: 2,
  edges: [[0, 1]],
  exitLayout: [0, 1],
  initial: [{ representativeId: 'A', probability: f(1) }],
  maxRationalBits: 256,
  maxPolicies: 100,
  maxWork: 10000,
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
          alternatives: [{ id: 'exit-repair', nextRepresentativeId: null, repair: [[0, 1]] }],
        },
      ],
    },
  ],
};
test('globally optimal absorbing mapping policy rejects a zero-cost nonterminating local repair', () => {
  const e = optimizeDynamicLoopMappingPolicy(request);
  assert.equal(e.status, 'optimal-declared-policy');
  assert.equal(e.examined, 2);
  assert.equal(e.absorbing, 1);
  assert.equal(e.optimum?.selection[0]?.alternativeId, 'move');
  assert.deepEqual(e.optimum?.report.expected?.swaps, f(2));
  assert.deepEqual(e.optimum?.report.expected?.iterations, f(2));
  assert.equal(
    optimizeDynamicLoopMappingPolicy({
      ...request,
      maximumExpectedIterations: { numerator: 1, denominator: 1 },
    }).status,
    'no-eligible-absorbing-policy',
  );
  assert.equal(
    optimizeDynamicLoopMappingPolicy({ ...request, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
  assert.equal(
    optimizeDynamicLoopMappingPolicy({ ...request, maxPolicies: 1 }).status,
    'policy-budget-exhausted',
  );
});
test('routing cannot alter loop termination semantics, and even unselected repairs must be valid', () => {
  const rep = request.representatives[0]!,
    outcome = rep.outcomes[0]!;
  assert.throws(
    () =>
      optimizeDynamicLoopMappingPolicy({
        ...request,
        representatives: [
          {
            ...rep,
            outcomes: [
              {
                ...outcome,
                alternatives: [
                  ...outcome.alternatives,
                  { id: 'wrong-exit', nextRepresentativeId: null, repair: [] },
                ],
              },
            ],
          },
          request.representatives[1]!,
        ],
      }),
    /disposition/,
  );
  assert.throws(
    () =>
      optimizeDynamicLoopMappingPolicy({
        ...request,
        representatives: [
          {
            ...rep,
            outcomes: [
              {
                ...outcome,
                alternatives: [
                  ...outcome.alternatives,
                  { id: 'bad-move', nextRepresentativeId: 'B', repair: [] },
                ],
              },
            ],
          },
          request.representatives[1]!,
        ],
      }),
    /does not reach/,
  );
});
