import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocateCertifiedPassiveMidpointSteps } from '../src/research/exact-passive-midpoint-allocation.js';
import { verifyPassiveMidpointAllocation } from '../src/research/exact-passive-midpoint-allocation-replay.js';
const c = (realNumerator: number) => ({ realNumerator, imaginaryNumerator: 0, denominator: 1 });
const step = (factor: number, stepDenominator = 1) => ({
  transport: [[c(0)]],
  dissipationFactor: [[c(factor)]],
  stepNumerator: 1,
  stepDenominator,
});
const r = {
  steps: [step(1), step(2)],
  maxRationalBits: 1024,
  maxWork: 100000,
  maxSubsteps: 40,
  toleranceNumerator: 1,
  toleranceDenominator: 4,
};
test('independent integer total DP proves original greedy allocation minimum and refined energy ledger', () => {
  const proof = allocateCertifiedPassiveMidpointSteps(r);
  assert.ok(proof.certificate);
  const actual = verifyPassiveMidpointAllocation(r, proof, 10000);
  assert.equal(actual.status, 'verified-minimal-certified-passive-midpoint-allocation');
  assert.equal(actual.certificate?.totalSubsteps, proof.certificate.totalSubsteps);
  assert.equal(
    verifyPassiveMidpointAllocation(r, proof, 1).status,
    'independent-allocation-work-withheld',
  );
  const bad = structuredClone(proof);
  bad.certificate.substepsPerInterval[0]!++;
  assert.equal(verifyPassiveMidpointAllocation(r, bad, 10000).status, 'proof-mismatch');
  const bad2 = structuredClone(proof);
  bad2.certificate.baseProof.certificate.perStep[0]!.generatorNormUpper.numerator = '6';
  assert.equal(verifyPassiveMidpointAllocation(r, bad2, 10000).status, 'proof-mismatch');
});
test('nonuniform hard denominator limits and exact zero generator still have defined finite optima', () => {
  const q = { ...r, steps: [step(1, 1000000), step(0)], maxSubsteps: 4, toleranceNumerator: 0 };
  const zero = { ...q, steps: [step(0, 1000000), step(0)] };
  const proof = allocateCertifiedPassiveMidpointSteps(zero);
  assert.equal(proof.certificate?.totalSubsteps, 2);
  assert.equal(
    verifyPassiveMidpointAllocation(zero, proof, 1000).status,
    'verified-minimal-certified-passive-midpoint-allocation',
  );
  assert.equal(
    allocateCertifiedPassiveMidpointSteps(q).status,
    'declared-substep-cap-insufficient',
  );
});
