import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchComplexDephasingSdpWitnesses } from '../src/research/complex-dephasing-sdp-witness-search.js';
import { verifyComplexDephasingSdpWitnessSearch } from '../src/research/complex-dephasing-sdp-witness-search-replay.js';
const z = (n: number, d = 1, im = 0) => ({
  realNumerator: n,
  imaginaryNumerator: im,
  denominator: d,
});
const weightedCorrelation = [
  [z(1), z(0, 2, 1), z(-1, 2), z(0)],
  [z(0, 2, -1), z(1), z(0, 2, -1), z(0)],
  [z(-1, 2), z(0, 2, 1), z(1), z(0)],
  [z(0), z(0), z(0), z(1)],
];
const request = {
  weightedCorrelation,
  dyadicDualBits: 4,
  maxPrimalPhaseAssignments: 64,
  maxDualPsdChecks: 100,
  maxIntegerBits: 128,
};
test('replay exact final SDP and independently computed complete primal menu', () => {
  const p = searchComplexDephasingSdpWitnesses(request);
  const v = verifyComplexDephasingSdpWitnessSearch(request, p);
  assert.equal(v.status, 'verified-complex-dephasing-SDP-search-admission');
  assert.deepEqual(v.certificate?.exactOptimum, { numerator: '11', denominator: '32' });
  assert.equal(v.certificate?.dualSearchTraceIndependentlyReplayed, false);
  assert.equal(v.certificate?.phaseAssignmentsIndependentlyReplayed, 64);
  const bad = structuredClone(p);
  bad.certificate!.selectedPrimalMethod = 'identity';
  assert.equal(verifyComplexDephasingSdpWitnessSearch(request, bad).status, 'proof-mismatch');
});
test('truncated search proves bracket only, rejects forged completeness and telemetry', () => {
  const r = { ...request, maxPrimalPhaseAssignments: 1, maxDualPsdChecks: 1 };
  const p = searchComplexDephasingSdpWitnesses(r);
  const v = verifyComplexDephasingSdpWitnessSearch(r, p);
  assert.equal(v.status, 'verified-complex-dephasing-SDP-search-admission');
  assert.equal(v.certificate?.phaseMenuComplete, false);
  assert.equal(v.certificate?.exactOptimum, null);
  const bad = structuredClone(p);
  bad.certificate!.phaseMenuComplete = true;
  assert.equal(verifyComplexDephasingSdpWitnessSearch(r, bad).status, 'proof-mismatch');
  const bad2 = structuredClone(p);
  bad2.certificate!.dualPsdChecks = 2;
  assert.equal(verifyComplexDephasingSdpWitnessSearch(r, bad2).status, 'proof-mismatch');
});
