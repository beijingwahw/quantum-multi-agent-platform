import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allocateHeterogeneousPassiveMidpointSteps } from '../src/research/exact-passive-midpoint-heterogeneous-allocation.js';
import { verifyHeterogeneousPassiveMidpointAllocation } from '../src/research/exact-passive-midpoint-heterogeneous-allocation-replay.js';
import { allocateCertifiedPassiveMidpointSteps } from '../src/research/exact-passive-midpoint-allocation.js';
const c = (realNumerator: number) => ({ realNumerator, imaginaryNumerator: 0, denominator: 1 });
const s = (factor: number) => ({
  transport: [[c(0)]],
  dissipationFactor: [[c(factor)]],
  stepNumerator: 1,
  stepDenominator: 1,
});
const r = {
  steps: [s(1), s(2)],
  maxRationalBits: 1024,
  maxWork: 100000,
  maxSubsteps: 40,
  toleranceNumerator: 1,
  toleranceDenominator: 4,
  intervalCosts: [
    { ticks: 100, physicalQubits: 1 },
    { ticks: 1, physicalQubits: 2 },
  ],
  maximumTicks: 400,
  maximumQubitTicks: 400,
  maximumPhysicalQubits: 2,
  maxDynamicStates: 10000,
  maxDynamicTransitions: 10000,
};
test('heterogeneous resource optimum differs from uniform substep minimum, independently verified over all original count vectors', () => {
  const p = allocateHeterogeneousPassiveMidpointSteps(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.counts, [2, 14]);
  assert.equal(p.certificate.totalTicks, '214');
  assert.equal(p.certificate.qubitTicks, '228');
  assert.ok(
    allocateCertifiedPassiveMidpointSteps(r).certificate!.totalSubsteps <
      p.certificate.totalSubsteps,
  );
  assert.equal(
    verifyHeterogeneousPassiveMidpointAllocation(r, p, 10000).status,
    'verified-heterogeneous-passive-midpoint-resource-optimum',
  );
  assert.equal(
    verifyHeterogeneousPassiveMidpointAllocation(r, p, 1).status,
    'independent-heterogeneous-work-withheld',
  );
  const bad = structuredClone(p);
  bad.certificate.counts[0] = 3;
  assert.equal(
    verifyHeterogeneousPassiveMidpointAllocation(r, bad, 10000).status,
    'proof-mismatch',
  );
  for (const caps of [
    { maximumTicks: 213 },
    { maximumQubitTicks: 227 },
    { maximumPhysicalQubits: 1 },
  ])
    assert.equal(
      allocateHeterogeneousPassiveMidpointSteps({ ...r, ...caps }).status,
      'declared-heterogeneous-caps-insufficient',
    );
  assert.equal(
    allocateHeterogeneousPassiveMidpointSteps({ ...r, maxDynamicTransitions: 1 }).status,
    'heterogeneous-dynamic-work-withheld',
  );
});
test('same-cost vectors with exact tie and zero generator have canonical minimum under independent enumeration', () => {
  const q = {
    ...r,
    steps: [s(0), s(0)],
    intervalCosts: [
      { ticks: 1, physicalQubits: 1 },
      { ticks: 1, physicalQubits: 1 },
    ],
    maxSubsteps: 5,
    toleranceNumerator: 0,
  };
  const p = allocateHeterogeneousPassiveMidpointSteps(q);
  assert.deepEqual(p.certificate?.counts, [1, 1]);
  assert.equal(
    verifyHeterogeneousPassiveMidpointAllocation(q, p, 1000).status,
    'verified-heterogeneous-passive-midpoint-resource-optimum',
  );
});
