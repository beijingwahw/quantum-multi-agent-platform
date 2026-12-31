import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectPassiveFockPureSignalFidelityMenu,
  type PassiveFockPureSignalFidelityMenuRequest,
} from '../src/core/qpu/passive-fock-pure-signal-fidelity-menu.js';
import { verifyPassiveFockPureSignalFidelityMenu } from '../src/core/qpu/passive-fock-pure-signal-fidelity-menu-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
    realNumerator,
    imaginaryNumerator,
    denominator,
  }),
  f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const base = { maximumPhotonCutoff: 1, maximumOrder: 2, maxRationalBits: 1024, maxWork: 1000 };
const vacuum = { ...base, components: [{ weight: f(1), coefficients: [c(1)] }] },
  photon = { ...base, components: [{ weight: f(1), coefficients: [c(0), c(1)] }] };
const x = {
  bits: [{ zero: [vacuum], one: [photon] }],
  auxiliary: [vacuum],
  modeUnitary: [
    [c(3, 0, 5), c(4, 0, 5)],
    [c(-4, 0, 5), c(3, 0, 5)],
  ],
  signalOutputMode: 0,
};
const r: PassiveFockPureSignalFidelityMenuRequest = {
  common: {
    model: {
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
    maximumMeanTraceDistance: f(0),
    maximumWorstInputTraceDistance: f(0),
  },
  candidates: [
    { ...x, id: 'mix', declaredPreparationTicks: 1 },
    {
      ...x,
      id: 'identity',
      declaredPreparationTicks: 2,
      modeUnitary: [
        [c(1), c(0)],
        [c(0), c(1)],
      ],
    },
  ],
  maximumPreparationTicks: 2,
  maximumIndependentExpansionWorkPerCandidate: 100000,
  maximumAggregateDeclaredWork: 262000,
};
test('finite fidelity menu separates ideal-model upper-certification, lower exclusion and unresolved interval', () => {
  const p = selectPassiveFockPureSignalFidelityMenu(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedId, 'identity');
  assert.deepEqual(
    p.certificate.rows.map((x) => x.classification),
    ['certified-ideal-model-lower-cap-violated', 'verified-ideal-model-upper-caps-met'],
  );
  assert.equal(
    verifyPassiveFockPureSignalFidelityMenu(r, p).status,
    'verified-passive-Fock-pure-signal-fidelity-menu-replay',
  );
  const q = {
      ...r,
      common: {
        ...r.common,
        maximumMeanTraceDistance: f(1),
        maximumWorstInputTraceDistance: f(7, 10),
      },
    },
    unresolved = selectPassiveFockPureSignalFidelityMenu(q);
  assert.equal(
    unresolved.certificate?.rows[0]!.classification,
    'not-established-by-finite-upper-bound',
  );
  const loose = { ...q, common: { ...q.common, maximumWorstInputTraceDistance: f(4, 5) } };
  assert.equal(selectPassiveFockPureSignalFidelityMenu(loose).certificate?.selectedId, 'mix');
  const bad = structuredClone(p);
  bad.certificate.selectedId = 'mix';
  assert.equal(verifyPassiveFockPureSignalFidelityMenu(r, bad).status, 'proof-mismatch');
});
