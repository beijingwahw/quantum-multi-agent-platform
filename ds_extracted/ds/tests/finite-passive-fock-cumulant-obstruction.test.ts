import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFinitePassiveFockCumulantObstruction } from '../src/research/finite-passive-fock-cumulant-obstruction.js';
import { verifyFinitePassiveFockCumulantObstruction } from '../src/research/finite-passive-fock-cumulant-obstruction-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base = { maximumPhotonCutoff: 4, maximumOrder: 4, maxRationalBits: 1024, maxWork: 10000 };
const two = { ...base, components: [{ weight: f(1), coefficients: [c(0), c(0), c(1)] }] };
const mix = {
  ...base,
  components: [
    { weight: f(1, 2), coefficients: [c(1)] },
    { weight: f(1, 2), coefficients: [c(0), c(0), c(0), c(0), c(1)] },
  ],
};
const r = {
  bits: [
    { zero: [two], one: [mix] },
    { zero: [two], one: [mix] },
  ],
  auxiliary: [],
  modeUnitary: [
    [c(3, 0, 5), c(4, 0, 5)],
    [c(-4, 0, 5), c(3, 0, 5)],
  ],
  signalOutputMode: 0,
  targetZero: two,
  targetOne: mix,
  targetTruthTable: [0, 1, 1, 0] as const,
  maximumOrder: 4,
  maximumTotalPhotonCutoff: 8,
  maxRationalBits: 1024,
  maximumSourceWork: 60000,
  maximumIndependentWorkPerSource: 10000,
  maximumAggregateIndependentSourceWork: 60000,
  maximumNetworkWork: 10000,
};
test('equal means but distinct fourth normal cumulants yield positive finite cutoff XOR trace-distance obstruction', () => {
  const p = certifyFinitePassiveFockCumulantObstruction(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.verifiedTotalPhotonCutoff, 8);
  assert.ok(
    BigInt(p.certificate.networkIndependentWorstFaceMeanTraceDistanceLowerBound.numerator) > 0n,
  );
  assert.equal(
    verifyFinitePassiveFockCumulantObstruction(r, p, 100000).status,
    'verified-finite-passive-Fock-normal-cumulant-obstruction',
  );
  const bad = structuredClone(p);
  bad.certificate.cumulantContinuityConstants[1]!.constant = '1';
  assert.equal(verifyFinitePassiveFockCumulantObstruction(r, bad, 100000).status, 'proof-mismatch');
  assert.equal(
    certifyFinitePassiveFockCumulantObstruction({ ...r, maximumTotalPhotonCutoff: 7 }).status,
    'finite-passive-Fock-cutoff-withheld',
  );
});
test('coherent mixture and complex amplitude passive unitary recover identical moments by independent product path', () => {
  const coherent = { ...base, components: [{ weight: f(1), coefficients: [c(1), c(0, 1)] }] },
    q = {
      ...r,
      bits: [{ zero: [two], one: [coherent] }, r.bits[1]!],
      modeUnitary: [
        [c(3, 0, 5), c(0, 4, 5)],
        [c(0, 4, 5), c(3, 0, 5)],
      ],
    };
  const p = certifyFinitePassiveFockCumulantObstruction(q);
  assert.equal(
    verifyFinitePassiveFockCumulantObstruction(q, p, 100000).status,
    'verified-finite-passive-Fock-normal-cumulant-obstruction',
  );
  assert.equal(
    verifyFinitePassiveFockCumulantObstruction(q, p, 1).status,
    'independent-passive-Fock-network-work-withheld',
  );
});
