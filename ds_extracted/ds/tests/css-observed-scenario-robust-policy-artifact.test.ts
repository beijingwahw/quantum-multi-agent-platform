import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssObservedScenarioRobustPolicyArtifact } from '../src/core/qpu/css-observed-scenario-robust-policy-artifact.js';
import { verifyCssObservedScenarioRobustPolicyArtifact } from '../src/core/qpu/css-observed-scenario-robust-policy-artifact-replay.js';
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
    { id: 'safe', initialErasures: [], rounds: [{ ...common, locatedLossEvents: [7] }] },
    { id: 'failure', initialErasures: [], rounds: [{ ...common, locatedLossEvents: [0] }] },
    { id: 'unknown', initialErasures: [8], rounds: [{ ...common, locatedLossEvents: [] }] },
  ],
  policy: [{ roundIndex: 0, observedErasures: [], reload: [] }],
  assumption: 'finite-declared-scenarios-ideal-interround-recovery' as const,
  reloadTicksPerSlot: 1,
  maximumTotalTicks: 10,
  maximumTotalReloads: 2,
  maximumDeclaredProofRegions: 300,
  maximumDeclaredRankWork: 300000,
};
const confidence = {
  modelId: 'scenario-sample',
  outcomes: ['safe', 'failure', 'unknown'],
  shots: Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    outcomeId: i < 8 ? 'safe' : i < 10 ? 'failure' : 'unknown',
  })),
  assumption: 'fixed-iid-categorical-outcome-shots' as const,
  alphaPerEndpoint: { numerator: '1', denominator: '120' },
  maximumFamilyAlpha: { numerator: '1', denominator: '20' },
  gridBits: 8,
  maxIntegerBits: 10000,
  maximumWork: 100000,
};
const r = { model, confidence, maximumReplayTerms: 1000, minimumSuccessUnits: 128 };
test('observed scenario categorical confidence independently binds robust model guarantee mass without claiming physical logical rates', () => {
  const p = compileCssObservedScenarioRobustPolicyArtifact(r);
  assert.equal(p.status, 'verified-css-observed-scenario-robust-policy-artifact');
  assert.equal(
    verifyCssObservedScenarioRobustPolicyArtifact(r, p).status,
    'verified-css-observed-scenario-robust-policy-artifact-replay',
  );
  assert.equal(
    p.artifact?.empiricalReferenceMasses.reduce((a, b) => a + b, 0),
    256,
  );
  assert.equal(
    compileCssObservedScenarioRobustPolicyArtifact({ ...r, maximumReplayTerms: 1 }).status,
    'css-observed-scenario-robust-policy-withheld',
  );
  if (!p.artifact) return;
  assert.equal(
    verifyCssObservedScenarioRobustPolicyArtifact(r, {
      ...p,
      artifact: { ...p.artifact, robustSuccessLowerNumerator: 256 },
    }).status,
    'proof-mismatch',
  );
});
