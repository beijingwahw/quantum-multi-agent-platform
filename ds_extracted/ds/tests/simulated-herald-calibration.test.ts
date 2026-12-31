import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  simulateHeraldCalibration,
  type SimulatedHeraldCalibrationRequest,
} from '../src/research/simulated-herald-calibration.js';
const f = (p: number, q: number) => ({ numerator: String(p), denominator: String(q) });
const r: SimulatedHeraldCalibrationRequest = {
  contextId: 'simulate-herald-profile',
  profiles: [
    {
      checkId: 'a',
      populationId: 'a',
      seed: 42,
      trials: 128,
      modelProbability: f(3, 4),
      alpha: f(1, 60),
    },
    {
      checkId: 'b',
      populationId: 'b',
      seed: 177,
      trials: 128,
      modelProbability: f(1, 1),
      alpha: f(1, 60),
    },
    {
      checkId: 'c',
      populationId: 'c',
      seed: 999,
      trials: 128,
      modelProbability: f(0, 1),
      alpha: f(1, 60),
    },
  ],
  maximumFamilyAlpha: f(1, 20),
  gridBits: 12,
  maxIntegerBits: 4096,
  maxWork: 100000,
  maxModelRationalBits: 128,
  maxRandomWords: 10000,
};
test('actual rational Bernoulli simulation records complete fixed profile counts and repeatable evidence', () => {
  const e = simulateHeraldCalibration(r);
  assert.equal(e.status, 'simulated-confidence-complete');
  assert.ok(e.evidence);
  const rows = e.evidence.confidenceRequest.profiles;
  assert.equal(rows.length, 3);
  assert.ok(rows[0]!.successes > 0 && rows[0]!.successes < 128);
  assert.equal(rows[1]!.successes, 128);
  assert.equal(rows[2]!.successes, 0);
  assert.deepEqual(simulateHeraldCalibration(r), e);
  assert.equal(e.evidence.randomWords, 128);
  assert.equal(
    simulateHeraldCalibration({ ...r, maxRandomWords: 1 }).status,
    'sampling-budget-exhausted',
  );
  assert.throws(
    () =>
      simulateHeraldCalibration({
        ...r,
        profiles: [r.profiles[0]!, { ...r.profiles[1]!, seed: 42 }],
      }),
    /duplicate/,
  );
});
