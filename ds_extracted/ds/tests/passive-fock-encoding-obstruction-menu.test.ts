import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  screenPassiveFockEncodingObstructionMenu,
  type PassiveFockEncodingObstructionMenuRequest,
} from '../src/core/qpu/passive-fock-encoding-obstruction-menu.js';
import { verifyPassiveFockEncodingObstructionMenu } from '../src/core/qpu/passive-fock-encoding-obstruction-menu-replay.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
    realNumerator,
    imaginaryNumerator,
    denominator,
  }),
  f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const b = { maximumPhotonCutoff: 4, maximumOrder: 4, maxRationalBits: 1024, maxWork: 10000 },
  two = { ...b, components: [{ weight: f(1), coefficients: [c(0), c(0), c(1)] }] },
  mix = {
    ...b,
    components: [
      { weight: f(1, 2), coefficients: [c(1)] },
      { weight: f(1, 2), coefficients: [c(0), c(0), c(0), c(0), c(1)] },
    ],
  };
const candidate = {
  id: 'finite',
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
};
const r: PassiveFockEncodingObstructionMenuRequest = {
  common: {
    targetZero: two,
    targetOne: mix,
    targetTruthTable: [0, 1, 1, 0],
    maximumOrder: 4,
    maximumTotalPhotonCutoff: 8,
    maxRationalBits: 1024,
    maximumSourceWork: 60000,
    maximumIndependentWorkPerSource: 10000,
    maximumAggregateIndependentSourceWork: 60000,
    maximumNetworkWork: 10000,
  },
  candidates: [candidate],
  maximumMeanTraceDistance: f(0),
  maximumWorstInputTraceDistance: f(0),
  maximumIndependentNetworkWorkPerCandidate: 100000,
  maximumAggregateWork: 230000,
};
test('lower-bound screen excludes impossible exact passive target and never promotes a loose error cap to admission', () => {
  const p = screenPassiveFockEncodingObstructionMenu(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.rows[0]!.classification, 'certified-excluded-by-lower-bound');
  assert.equal(
    verifyPassiveFockEncodingObstructionMenu(r, p).status,
    'verified-passive-Fock-encoding-obstruction-menu',
  );
  const q = { ...r, maximumMeanTraceDistance: f(1), maximumWorstInputTraceDistance: f(1) },
    loose = screenPassiveFockEncodingObstructionMenu(q);
  assert.equal(loose.certificate?.rows[0]!.classification, 'not-excluded-by-tested-lower-bounds');
  assert.equal(loose.certificate?.admissionEstablished, false);
  const bad = structuredClone(p);
  bad.certificate.rows[0]!.classification = 'not-excluded-by-tested-lower-bounds';
  assert.equal(verifyPassiveFockEncodingObstructionMenu(r, bad).status, 'proof-mismatch');
  assert.equal(
    screenPassiveFockEncodingObstructionMenu({ ...r, maximumIndependentNetworkWorkPerCandidate: 1 })
      .certificate?.rows[0]!.classification,
    'proof-withheld',
  );
});
