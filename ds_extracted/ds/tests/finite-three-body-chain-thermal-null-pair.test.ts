import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareFiniteThreeBodyChainThermalNullPair,
  type FiniteThreeBodyChainThermalNullPairRequest,
} from '../src/research/finite-three-body-chain-thermal-null-pair.js';
import { verifyFiniteThreeBodyChainThermalNullPair } from '../src/research/finite-three-body-chain-thermal-null-pair-replay.js';
test('paired thermal null uses actual derived target mean, identical sample count and deterministic rejection ranks', () => {
  const r: FiniteThreeBodyChainThermalNullPairRequest = {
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
  const p = compareFiniteThreeBodyChainThermalNullPair(r);
  assert.ok(p.certificate?.paired);
  assert.equal(p.certificate.paired.sampleCount, r.candidateSamples.length);
  assert.deepEqual(p.certificate.paired.matchedBase, { numerator: 1, denominator: 2 });
  assert.equal(p.certificate.paired.groundEnergy, '-1');
  assert.equal(p.certificate.paired.candidateSumResidual, '2');
  assert.equal(p.certificate.quantumAdvantageEstablished, false);
  assert.equal(
    verifyFiniteThreeBodyChainThermalNullPair(r, p).status,
    'verified-declared-three-body-chain-thermal-null-pair',
  );
  const q = compareFiniteThreeBodyChainThermalNullPair(r);
  assert.deepEqual(q, p);
  const changed = { ...r, candidateSamples: [[-1], [-1], [-1], [1]] as const },
    a = compareFiniteThreeBodyChainThermalNullPair(changed);
  assert.equal(a.certificate?.paired, null);
  assert.equal(
    verifyFiniteThreeBodyChainThermalNullPair({ ...r, classicalNullSeed: 1 }, p).status,
    'proof-mismatch',
  );
});
