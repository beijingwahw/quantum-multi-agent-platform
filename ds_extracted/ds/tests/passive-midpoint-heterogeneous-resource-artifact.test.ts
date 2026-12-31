import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compilePassiveMidpointHeterogeneousResourceArtifact } from '../src/core/qpu/passive-midpoint-heterogeneous-resource-artifact.js';
import { verifyPassiveMidpointHeterogeneousResourceArtifact } from '../src/core/qpu/passive-midpoint-heterogeneous-resource-artifact-replay.js';
const c = (realNumerator: number) => ({ realNumerator, imaginaryNumerator: 0, denominator: 1 });
const s = (factor: number) => ({
  transport: [[c(0)]],
  dissipationFactor: [[c(factor)]],
  stepNumerator: 1,
  stepDenominator: 1,
});
const r = {
  allocation: {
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
    maximumTicks: 214,
    maximumQubitTicks: 228,
    maximumPhysicalQubits: 2,
    maxDynamicStates: 10000,
    maxDynamicTransitions: 10000,
  },
  maximumIndependentTransitions: 10000,
};
test('heterogeneous serial artifact binds exact cumulative ticks and volume at every verified subdivision', () => {
  const p = compilePassiveMidpointHeterogeneousResourceArtifact(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.rows.length, 16);
  assert.equal(p.certificate.rows[1]!.endTick, '200');
  assert.equal(p.certificate.rows[2]!.cumulativeQubitTicks, '202');
  assert.deepEqual(p.certificate.ledger, {
    totalTicks: '214',
    qubitTicks: '228',
    peakPhysicalQubits: 2,
  });
  assert.equal(
    verifyPassiveMidpointHeterogeneousResourceArtifact(r, p).status,
    'verified-heterogeneous-midpoint-resource-artifact',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[2]!.cumulativeQubitTicks = '201';
  assert.equal(verifyPassiveMidpointHeterogeneousResourceArtifact(r, bad).status, 'proof-mismatch');
  assert.equal(
    compilePassiveMidpointHeterogeneousResourceArtifact({ ...r, maximumIndependentTransitions: 1 })
      .status,
    'heterogeneous-passive-midpoint-proof-withheld',
  );
});
