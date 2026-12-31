import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compilePassiveMidpointResourceArtifact } from '../src/core/qpu/passive-midpoint-resource-artifact.js';
import { verifyPassiveMidpointResourceArtifact } from '../src/core/qpu/passive-midpoint-resource-artifact-replay.js';
const c = (realNumerator: number) => ({ realNumerator, imaginaryNumerator: 0, denominator: 1 });
const s = {
  transport: [[c(0)]],
  dissipationFactor: [[c(1)]],
  stepNumerator: 1,
  stepDenominator: 1,
};
const r = {
  allocation: {
    steps: [s],
    maxRationalBits: 512,
    maxWork: 10000,
    maxSubsteps: 8,
    toleranceNumerator: 1,
    toleranceDenominator: 8,
  },
  maxIndependentTransitions: 1000,
  perSubstep: { ticks: 3, physicalQubits: 5 },
  hardCaps: { deadlineTicks: 6, maximumQubitTicks: 30, maximumPhysicalQubits: 5 },
};
test('compile only independently minimal serial passive plan under exact declared tick, volume and peak caps', () => {
  const p = compilePassiveMidpointResourceArtifact(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.ledger, {
    totalTicks: '6',
    qubitTicks: '30',
    peakPhysicalQubits: 5,
  });
  assert.deepEqual(
    p.certificate.rows.map((row) => [row.startTick, row.endTick, row.stepDenominator]),
    [
      ['0', '3', 2],
      ['3', '6', 2],
    ],
  );
  assert.equal(
    verifyPassiveMidpointResourceArtifact(r, p).status,
    'verified-passive-midpoint-declared-resource-artifact',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[0]!.endTick = '4';
  assert.equal(verifyPassiveMidpointResourceArtifact(r, bad).status, 'proof-mismatch');
  for (const caps of [
    { deadlineTicks: 5 },
    { maximumQubitTicks: 29 },
    { maximumPhysicalQubits: 4 },
  ])
    assert.equal(
      compilePassiveMidpointResourceArtifact({ ...r, hardCaps: { ...r.hardCaps, ...caps } }).status,
      'passive-midpoint-uniform-resource-inadmissible',
    );
  assert.equal(
    compilePassiveMidpointResourceArtifact({ ...r, maxIndependentTransitions: 1 }).status,
    'passive-midpoint-optimum-proof-withheld',
  );
});
