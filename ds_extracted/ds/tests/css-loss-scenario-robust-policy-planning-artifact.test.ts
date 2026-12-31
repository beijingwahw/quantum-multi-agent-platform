import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssLossScenarioRobustPolicyPlanningArtifact } from '../src/core/qpu/css-loss-scenario-robust-policy-planning-artifact.js';
import { verifyCssLossScenarioRobustPolicyPlanningArtifact } from '../src/core/qpu/css-loss-scenario-robust-policy-planning-artifact-replay.js';
const h = ['1111000', '1100110', '1010101'],
  checks = [...h.map((x) => x + '00'), '000000011'],
  common = { id: 'r0', maximumUnknownErrors: 1, durationTicks: 1 };
const model = {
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
      id: 'state',
      weightNumerator: 2,
      initialErasures: [8],
      rounds: [{ ...common, locatedLossEvents: [] }],
    },
  ],
  denominator: 10,
  assumption: 'finite-declared-scenarios-ideal-interround-recovery' as const,
  reloadTicksPerSlot: 1,
  maximumTotalTicks: 10,
  maximumTotalReloads: 2,
  minimumSuccessNumerator: 6,
  maximumDeclaredProofRegions: 300,
  maximumDeclaredRankWork: 300000,
};
const base = [{ roundIndex: 0, observedErasures: [], reload: [] }];
const r = {
  model,
  probabilityBox: [
    { id: 'safe', lowerNumerator: 4, upperNumerator: 7 },
    { id: 'failure', lowerNumerator: 1, upperNumerator: 4 },
    { id: 'state', lowerNumerator: 1, upperNumerator: 4 },
  ],
  candidates: [
    { id: 'partial', policy: base },
    { id: 'covered', policy: [...base, { roundIndex: 0, observedErasures: [8], reload: [8] }] },
  ],
  maximumMenuDeclaredRegions: 600,
  maximumMenuDeclaredRankWork: 600000,
};
test('materialize only original robust chance-admitted policy table and worst-case mass', () => {
  const p = compileCssLossScenarioRobustPolicyPlanningArtifact(r);
  assert.equal(p.status, 'verified-css-loss-scenario-robust-policy-planning-artifact');
  assert.equal(p.artifact?.selectedPolicyId, 'covered');
  assert.equal(p.artifact?.robustSuccessLowerNumerator, 6);
  assert.equal(
    verifyCssLossScenarioRobustPolicyPlanningArtifact(r, p).status,
    'verified-css-loss-scenario-robust-policy-planning-artifact-replay',
  );
  if (!p.artifact) return;
  assert.equal(
    verifyCssLossScenarioRobustPolicyPlanningArtifact(r, {
      ...p,
      artifact: { ...p.artifact, policy: base },
    }).status,
    'proof-mismatch',
  );
});
