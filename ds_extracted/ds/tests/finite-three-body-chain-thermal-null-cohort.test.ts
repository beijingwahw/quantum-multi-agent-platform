import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareFiniteThreeBodyChainThermalNullCohort } from '../src/research/finite-three-body-chain-thermal-null-cohort.js';
import { verifyFiniteThreeBodyChainThermalNullCohort } from '../src/research/finite-three-body-chain-thermal-null-cohort-replay.js';
import type { FiniteThreeBodyChainThermalNullPairRequest } from '../src/research/finite-three-body-chain-thermal-null-pair.js';
test('complete same-budget cohort verifies conditional exact sign statistics and does not drop unmatched trials', () => {
  const pair: FiniteThreeBodyChainThermalNullPairRequest = {
    match: {
      common: {
        chain: {
          fields: [1],
          nearestCouplings: [],
          nextNearestCouplings: [],
          tripletCouplings: [],
          maximumTransitions: 10,
        },
        biasPriorWeights: [[1, 1]],
        maximumLocalEnergyRange: 4,
        maximumIntegerBits: 1024,
        maximumWork: 1000,
      },
      candidateBases: [
        { numerator: 1, denominator: 1 },
        { numerator: 1, denominator: 2 },
        { numerator: 1, denominator: 3 },
      ],
      maximumAbsoluteMismatch: { numerator: 0, denominator: 1 },
      maximumAggregateWork: 3000,
      maxRationalBits: 1024,
    },
    candidateOrigin: 'simulated',
    candidateSamples: [[-1], [-1], [-1], [-1], [1]],
    classicalNullSeed: 48077,
    maximumRandomWords: 1000,
    maximumObservedWork: 1000,
  };
  const other = {
      ...pair,
      classicalNullSeed: 48078,
      candidateSamples: [[1], [-1], [-1], [-1], [-1]] as const,
    },
    r = {
      trials: [
        { id: 'a', pair },
        { id: 'b', pair: other },
      ],
      maximumAggregateObservedWork: 2000,
      maximumAggregateMatchingWork: 6000,
    },
    p = compareFiniteThreeBodyChainThermalNullCohort(r);
  assert.ok(p.certificate?.bestResidualStatistics);
  assert.equal(p.certificate.matchedTrials, 2);
  assert.equal(p.certificate.signTestIndependenceOrExchangeabilityEstablished, false);
  assert.equal(
    verifyFiniteThreeBodyChainThermalNullCohort(r, p).status,
    'verified-declared-three-body-chain-thermal-null-cohort',
  );
  const unmatched = {
      ...r,
      trials: [
        r.trials[0]!,
        {
          ...r.trials[1]!,
          pair: { ...other, candidateSamples: [[1], [-1], [-1], [1], [-1]] as const },
        },
      ],
    },
    q = compareFiniteThreeBodyChainThermalNullCohort(unmatched);
  assert.equal(q.certificate?.unmatchedTrials, 1);
  assert.equal(q.certificate?.bestResidualStatistics, null);
  assert.throws(
    () =>
      compareFiniteThreeBodyChainThermalNullCohort({
        ...r,
        trials: [r.trials[0]!, { id: 'b', pair: { ...pair, classicalNullSeed: 48078 } }],
      }),
    /Repeated exact original/,
  );
});
