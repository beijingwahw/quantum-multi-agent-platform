import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateConfidenceSyndromeDeadline,
  type SimulatedConfidenceSyndromeDeadlineRequest,
} from '../src/research/simulated-confidence-syndrome-deadline.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SimulatedConfidenceSyndromeDeadlineRequest = {
  calibration: {
    contextId: 'end-to-end-heg',
    profiles: [
      {
        checkId: 'a',
        populationId: 'a',
        seed: 42,
        trials: 128,
        modelProbability: f(1, 1),
        alpha: f(1, 40),
      },
      {
        checkId: 'b',
        populationId: 'b',
        seed: 177,
        trials: 128,
        modelProbability: f(1, 1),
        alpha: f(1, 40),
      },
    ],
    maximumFamilyAlpha: f(1, 20),
    gridBits: 12,
    maxIntegerBits: 4096,
    maxWork: 100000,
    maxModelRationalBits: 128,
    maxRandomWords: 10000,
  },
  buffers: [
    { checkId: 'a', bufferSlots: 1 },
    { checkId: 'b', bufferSlots: 1 },
  ],
  schedule: {
    assumption: 'independent-declared-subset-blocks',
    moduleCount: 3,
    checks: [
      { id: 'a', phase: 'X', modules: [0, 1] },
      { id: 'b', phase: 'X', modules: [1, 2] },
    ],
    groups: [
      { phase: 'X', checkIds: ['a'] },
      { phase: 'X', checkIds: ['b'] },
    ],
    maximumRoundSlots: 6,
    cutoffRanges: [
      { minimumSlots: 2, maximumSlots: 5 },
      { minimumSlots: 2, maximumSlots: 5 },
    ],
    targetAllAcquired: f(9, 10),
    maxRationalBits: 4096,
    maxWork: 200000,
    blocks: [{ id: 'pair', subsetIndices: [0, 1] }],
  },
};
test('complete simulated profile outcomes drive simultaneous conditional deadline proof end to end', () => {
  const e = simulateConfidenceSyndromeDeadline(r);
  assert.equal(e.status, 'certified-simulated-conditional-deadline');
  assert.equal(e.certificate?.meetsDeclaredTarget, true);
  assert.equal(e.certificate?.simulation.confidenceRequest.profiles[0]?.successes, 128);
  assert.deepEqual(e.certificate?.deadline.simultaneousConfidenceLower, f(19, 20));
  assert.deepEqual(simulateConfidenceSyndromeDeadline(r), e);
  const weak = simulateConfidenceSyndromeDeadline({
    ...r,
    calibration: {
      ...r.calibration,
      profiles: [
        r.calibration.profiles[0]!,
        { ...r.calibration.profiles[1]!, modelProbability: f(0, 1) },
      ],
    },
  });
  assert.equal(weak.certificate?.meetsDeclaredTarget, false);
  assert.equal(
    simulateConfidenceSyndromeDeadline({ ...r, calibration: { ...r.calibration, maxWork: 1 } })
      .status,
    'calibration-withheld',
  );
  assert.equal(
    simulateConfidenceSyndromeDeadline({ ...r, schedule: { ...r.schedule, maxWork: 1 } }).status,
    'deadline-proof-withheld',
  );
});
