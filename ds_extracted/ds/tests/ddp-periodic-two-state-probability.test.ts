import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateDdpPeriodicTwoStateProbability,
  type DdpPeriodicTwoStateRequest,
} from '../src/research/ddp-periodic-two-state-probability.js';
import { replayDdpPeriodicTwoStateNumerically } from '../src/research/ddp-periodic-two-state-numerical-replay.js';
test('Rosen-Zener and Allen-Eberly closed forms agree with independent real-time integration in both regimes and threshold', () => {
  const rows: DdpPeriodicTwoStateRequest[] = [
    { model: 'rosen-zener', coupling: 0.6, detuning: 0.9, timeScale: 1, repeatedPairs: 8 },
    { model: 'rosen-zener', coupling: 1, detuning: 0, timeScale: 1, repeatedPairs: 8 },
    { model: 'allen-eberly', coupling: 0.6, detuning: 0.5, timeScale: 1, repeatedPairs: 8 },
    { model: 'allen-eberly', coupling: 0.6, detuning: 0.9, timeScale: 1, repeatedPairs: 8 },
    { model: 'allen-eberly', coupling: 0.6, detuning: 0.6, timeScale: 1, repeatedPairs: 8 },
  ];
  for (const model of rows) {
    const p = evaluateDdpPeriodicTwoStateProbability(model);
    const q = replayDdpPeriodicTwoStateNumerically(
      {
        model,
        dimensionlessWindow: 20,
        steps: 10000,
        maximumRefinementDifference: 1e-6,
        maximumAsymptoticDifference: 1e-6,
      },
      p,
    );
    assert.equal(q.status, 'independent-solvable-two-state-numerical-crosscheck');
    if (p.certificate.periodicPairSeries !== null) {
      assert.ok(
        Math.abs(
          p.certificate.signedAmplitude - p.certificate.periodicPairSeries.finiteSignedAmplitude,
        ) <=
          p.certificate.periodicPairSeries.analyticAbsoluteAmplitudeTail + 1e-15,
      );
    }
  }
});
test('finite-pair contour truncation can overestimate probability, while zero-gap series is withheld', () => {
  const p = evaluateDdpPeriodicTwoStateProbability({
    model: 'rosen-zener',
    coupling: 1,
    detuning: 0.01,
    timeScale: 1,
    repeatedPairs: 1,
  });
  assert.ok(p.certificate.periodicPairSeries);
  assert.ok(p.certificate.periodicPairSeries.nearestPairProbability > 1);
  const q = evaluateDdpPeriodicTwoStateProbability({
    model: 'rosen-zener',
    coupling: 1,
    detuning: 0,
    timeScale: 1,
    repeatedPairs: 1,
  });
  assert.equal(q.certificate.periodicPairSeries, null);
  assert.ok(Math.abs(q.certificate.infiniteTimeClosedFormProbability - 1) < 1e-14);
});
