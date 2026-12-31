import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyFinitePassiveFockSignalFidelity,
  type FinitePassiveFockSignalFidelityRequest,
} from '../src/research/finite-passive-fock-signal-fidelity.js';
import { verifyFinitePassiveFockSignalFidelity } from '../src/research/finite-passive-fock-signal-fidelity-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
    realNumerator,
    imaginaryNumerator,
    denominator,
  }),
  f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base = { maximumPhotonCutoff: 1, maximumOrder: 2, maxRationalBits: 1024, maxWork: 1000 };
const vacuum = { ...base, components: [{ weight: f(1), coefficients: [c(1)] }] },
  photon = { ...base, components: [{ weight: f(1), coefficients: [c(0), c(1)] }] };
const r: FinitePassiveFockSignalFidelityRequest = {
  model: {
    bits: [{ zero: [vacuum], one: [photon] }],
    auxiliary: [vacuum],
    modeUnitary: [
      [c(3, 0, 5), c(4, 0, 5)],
      [c(-4, 0, 5), c(3, 0, 5)],
    ],
    signalOutputMode: 0,
    targetZero: vacuum,
    targetOne: photon,
    targetTruthTable: [0, 1],
    maximumOrder: 2,
    maximumTotalPhotonCutoff: 1,
    maxRationalBits: 1024,
    maximumSourceWork: 5000,
    maximumIndependentWorkPerSource: 1000,
    maximumAggregateIndependentSourceWork: 5000,
    maximumNetworkWork: 1000,
  },
  maximumIndependentCumulantNetworkWork: 10000,
  maximumMixtureComponentsPerWord: 16,
  maximumGlobalPolynomialTerms: 100,
  maximumExpansionWork: 10000,
  maximumMeanTraceDistance: f(3, 5),
  maximumWorstInputTraceDistance: f(4, 5),
};
test('ideal finite passive beamsplitter pure signal fidelity gives exact upper squared cap and independent occupation replay', () => {
  const p = certifyFinitePassiveFockSignalFidelity(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.rows[1]!.fidelity, { numerator: '9', denominator: '25' });
  assert.deepEqual(p.certificate.meanTraceDistanceUpperBoundSquared, {
    numerator: '8',
    denominator: '25',
  });
  assert.deepEqual(p.certificate.worstTraceDistanceUpperBoundSquared, {
    numerator: '16',
    denominator: '25',
  });
  assert.equal(p.certificate.allDeclaredUpperCapsMet, true);
  assert.equal(
    verifyFinitePassiveFockSignalFidelity(r, p, 100000).status,
    'verified-finite-passive-Fock-pure-signal-fidelity',
  );
  const bad = structuredClone(p);
  bad.certificate.rows[1]!.fidelity.numerator = '10';
  assert.equal(verifyFinitePassiveFockSignalFidelity(r, bad, 100000).status, 'proof-mismatch');
  assert.equal(
    certifyFinitePassiveFockSignalFidelity({ ...r, maximumWorstInputTraceDistance: f(79, 100) })
      .certificate?.allDeclaredUpperCapsMet,
    false,
  );
  assert.equal(
    verifyFinitePassiveFockSignalFidelity(r, p, 1).status,
    'independent-passive-Fock-fidelity-expansion-withheld',
  );
});
test('mixed input and coherent pure target preserve exact finite projection on identity optical network', () => {
  const plus = { ...base, components: [{ weight: f(1), coefficients: [c(1), c(0, 1)] }] },
    mixed = {
      ...base,
      components: [
        { weight: f(1, 2), coefficients: [c(1)] },
        { weight: f(1, 2), coefficients: [c(0), c(1)] },
      ],
    };
  const q = {
    ...r,
    model: {
      ...r.model,
      bits: [{ zero: [plus], one: [mixed] }],
      modeUnitary: [
        [c(1), c(0)],
        [c(0), c(1)],
      ],
      targetZero: plus,
      targetOne: plus,
    },
  };
  const p = certifyFinitePassiveFockSignalFidelity(q);
  assert.deepEqual(p.certificate?.rows[0]!.fidelity, { numerator: '1', denominator: '1' });
  assert.deepEqual(p.certificate?.rows[1]!.fidelity, { numerator: '1', denominator: '2' });
  assert.equal(
    verifyFinitePassiveFockSignalFidelity(q, p, 100000).status,
    'verified-finite-passive-Fock-pure-signal-fidelity',
  );
});
