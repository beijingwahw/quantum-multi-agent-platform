import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssLossScenarioPolicyAdmission } from '../src/research/css-loss-scenario-policy-admission.js';
import { verifyCssLossScenarioPolicyAdmission } from '../src/research/css-loss-scenario-policy-admission-replay.js';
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
test('independent nonanticipative scenario replay verifies exact success bracket and rejects changed classifications', () => {
  const p = certifyCssLossScenarioPolicyAdmission(r);
  assert.equal(
    verifyCssLossScenarioPolicyAdmission(r, p).status,
    'verified-css-loss-scenario-policy-admission',
  );
  assert.equal(
    verifyCssLossScenarioPolicyAdmission(r, {
      ...p,
      certificate: { ...p.certificate, successLowerNumerator: 8 },
    }).status,
    'proof-mismatch',
  );
  const c = p.certificate;
  const evidence = [...c.evidence];
  evidence[2] = { ...evidence[2]!, classification: 'certified-success' };
  assert.equal(
    verifyCssLossScenarioPolicyAdmission(r, { ...p, certificate: { ...c, evidence } }).status,
    'proof-mismatch',
  );
  assert.throws(
    () => certifyCssLossScenarioPolicyAdmission({ ...r, policy: [...r.policy, ...r.policy] }),
    /policy entry/,
  );
});
