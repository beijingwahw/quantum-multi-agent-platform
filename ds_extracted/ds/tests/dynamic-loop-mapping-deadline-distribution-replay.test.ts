import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyDynamicLoopMappingDeadlineDistribution } from '../src/research/dynamic-loop-mapping-deadline-distribution.js';
import { verifyDynamicLoopMappingDeadlineDistribution } from '../src/research/dynamic-loop-mapping-deadline-distribution-replay.js';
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
test('independent grouped transition kernel replays exact joint finite deadline and budget mass', () => {
  const p = certifyDynamicLoopMappingDeadlineDistribution(r),
    v = verifyDynamicLoopMappingDeadlineDistribution(r, p);
  assert.equal(v.status, 'verified-dynamic-loop-deadline-swap-distribution');
  assert.deepEqual(v.certificate?.exitWithinDeadlineAndSwapBudget, f(3, 4));
  const bad = structuredClone(p);
  bad.certificate!.exitHistogram[0]!.mass.numerator = '2';
  assert.equal(verifyDynamicLoopMappingDeadlineDistribution(r, bad).status, 'proof-mismatch');
});
