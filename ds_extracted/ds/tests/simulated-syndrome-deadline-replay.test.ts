import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifySimulatedSyndromeDeadlineReplay } from '../src/research/simulated-syndrome-deadline-replay.js';
import {
  simulateConfidenceSyndromeDeadline,
  type SimulatedConfidenceSyndromeDeadlineRequest,
} from '../src/research/simulated-confidence-syndrome-deadline.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SimulatedConfidenceSyndromeDeadlineRequest = {
  calibration: {
    contextId: 'replay-heg',
    profiles: [
      {
        checkId: 'a',
        populationId: 'a',
        seed: 42,
        trials: 64,
        modelProbability: f(9, 10),
        alpha: f(1, 40),
      },
      {
        checkId: 'b',
        populationId: 'b',
        seed: 177,
        trials: 64,
        modelProbability: f(9, 10),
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
    targetAllAcquired: f(3, 4),
    maxRationalBits: 4096,
    maxWork: 200000,
    blocks: [{ id: 'pair', subsetIndices: [0, 1] }],
  },
};
const budget = { maxRandomWords: 10000, maxConfidenceWork: 100000, maxDeadlineWork: 200000 };
test('whole simulated syndrome deadline evidence replay rejects altered counts or digest and refuses smaller declared budget', () => {
  const original = simulateConfidenceSyndromeDeadline(r);
  assert.ok(original.certificate);
  assert.equal(verifySimulatedSyndromeDeadlineReplay(r, original, budget).status, 'verified');
  const modified = {
    ...original,
    certificate: {
      ...original.certificate,
      simulation: { ...original.certificate.simulation, recordDigest: '0'.repeat(64) },
    },
  };
  assert.equal(
    verifySimulatedSyndromeDeadlineReplay(r, modified, budget).status,
    'simulation-artifact-mismatch',
  );
  assert.equal(
    verifySimulatedSyndromeDeadlineReplay(r, original, { ...budget, maxRandomWords: 9999 }).status,
    'replay-budget-insufficient',
  );
  assert.equal(
    verifySimulatedSyndromeDeadlineReplay(
      {
        ...r,
        calibration: {
          ...r.calibration,
          profiles: [r.calibration.profiles[0]!, { ...r.calibration.profiles[1]!, seed: 178 }],
        },
      },
      original,
      budget,
    ).status,
    'simulation-artifact-mismatch',
  );
});
