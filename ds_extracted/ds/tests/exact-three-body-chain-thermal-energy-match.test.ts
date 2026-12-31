import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  matchExactThreeBodyChainThermalEnergy,
  type ExactThreeBodyChainThermalEnergyMatchRequest,
} from '../src/research/exact-three-body-chain-thermal-energy-match.js';
import { verifyExactThreeBodyChainThermalEnergyMatch } from '../src/research/exact-three-body-chain-thermal-energy-match-replay.js';
test('exact energy matching grid chooses q=1/2 for one-spin mean -3/5, with explicit mismatch exclusion', () => {
  const r: ExactThreeBodyChainThermalEnergyMatchRequest = {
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
    declaredTargetMeanEnergy: { numerator: -3, denominator: 5 },
    maximumAbsoluteMismatch: { numerator: 0, denominator: 1 },
    targetEvidenceOrigin: 'simulated',
    targetEvidenceDigest: 'a'.repeat(64),
    maximumAggregateWork: 3000,
    maxRationalBits: 1024,
  };
  const p = matchExactThreeBodyChainThermalEnergy(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedIndex, 1);
  assert.deepEqual(p.certificate.nearestExactAbsoluteMismatch, {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(
    verifyExactThreeBodyChainThermalEnergyMatch(r, p).status,
    'verified-finite-declared-three-body-chain-thermal-energy-match',
  );
  const changed = { ...r, declaredTargetMeanEnergy: { numerator: -1, denominator: 2 } },
    q = matchExactThreeBodyChainThermalEnergy(changed);
  assert.equal(q.certificate?.selectedIndex, null);
  assert.equal(q.certificate?.nearestGridIndex, 1);
  assert.equal(
    verifyExactThreeBodyChainThermalEnergyMatch({ ...r, targetEvidenceDigest: 'b'.repeat(64) }, p)
      .status,
    'proof-mismatch',
  );
});
