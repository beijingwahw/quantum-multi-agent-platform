import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyCssLossScenarioRobustPolicy } from '../src/research/css-loss-scenario-robust-policy.js';
import { verifyCssLossScenarioRobustPolicy } from '../src/research/css-loss-scenario-robust-policy-replay.js';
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
test('robust scenario probability box widens original exact nominal guarantee bracket with independent complementary capacities', () => {
  const m = {
    policy: r,
    probabilityBox: [
      { id: 'safe', lowerNumerator: 4, upperNumerator: 7 },
      { id: 'failure', lowerNumerator: 1, upperNumerator: 4 },
      { id: 'unresolved', lowerNumerator: 1, upperNumerator: 4 },
    ],
  };
  const p = certifyCssLossScenarioRobustPolicy(m);
  assert.equal(p.certificate?.lowerWitness.numerator, 4);
  assert.equal(p.certificate?.upperWitness.numerator, 9);
  assert.equal(
    verifyCssLossScenarioRobustPolicy(m, p).status,
    'verified-css-loss-scenario-robust-policy',
  );
  if (!p.certificate) return;
  assert.equal(
    verifyCssLossScenarioRobustPolicy(m, {
      ...p,
      certificate: {
        ...p.certificate,
        lowerWitness: { ...p.certificate.lowerWitness, numerator: 5 },
      },
    }).status,
    'proof-mismatch',
  );
});
