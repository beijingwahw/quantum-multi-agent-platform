import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssLossScenarioPolicyAdmission } from '../src/research/css-loss-scenario-policy-admission.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '00'), '000000011'];
const common = { id: 'r0', maximumUnknownErrors: 1, durationTicks: 1 };
const r = {
  geometry: {
    qubits: 9,
    xChecks: checks,
    zChecks: checks,
    maximumRegions: 100,
    maximumRankWork: 100000,
  },
  scenarios: [
    {
      id: 'safe',
      weightNumerator: 6,
      initialErasures: [],
      rounds: [{ ...common, locatedLossEvents: [7] }],
    },
    {
      id: 'failure',
      weightNumerator: 2,
      initialErasures: [],
      rounds: [{ ...common, locatedLossEvents: [0] }],
    },
    {
      id: 'unresolved',
      weightNumerator: 2,
      initialErasures: [8],
      rounds: [{ ...common, locatedLossEvents: [] }],
    },
  ],
  denominator: 10,
  policy: [{ roundIndex: 0, observedErasures: [], reload: [] }],
  assumption: 'finite-declared-scenarios-ideal-interround-recovery' as const,
  reloadTicksPerSlot: 1,
  maximumTotalTicks: 10,
  maximumTotalReloads: 2,
  minimumSuccessNumerator: 7,
  maximumDeclaredProofRegions: 300,
  maximumDeclaredRankWork: 300000,
};
test('exact finite correlated scenario mass separates verified success, counterexample and unresolved policy entry', () => {
  const p = certifyCssLossScenarioPolicyAdmission(r);
  assert.equal(p.status, 'css-loss-scenario-policy-unresolved');
  assert.equal(p.certificate.successLowerNumerator, 6);
  assert.equal(p.certificate.successUpperNumerator, 8);
  assert.equal(p.certificate.certifiedFailureNumerator, 2);
  assert.equal(p.certificate.unresolvedNumerator, 2);
  assert.equal(
    certifyCssLossScenarioPolicyAdmission({ ...r, minimumSuccessNumerator: 6 }).status,
    'certified-css-loss-scenario-policy-admitted',
  );
  assert.equal(
    certifyCssLossScenarioPolicyAdmission({ ...r, minimumSuccessNumerator: 9 }).status,
    'certified-css-loss-scenario-policy-insufficient',
  );
});
