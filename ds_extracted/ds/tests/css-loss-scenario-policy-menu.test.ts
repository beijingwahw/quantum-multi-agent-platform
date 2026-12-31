import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectCssLossScenarioPolicyMenu } from '../src/research/css-loss-scenario-policy-menu.js';
import { verifyCssLossScenarioPolicyMenu } from '../src/research/css-loss-scenario-policy-menu-replay.js';
const h = ['1111000', '1100110', '1010101'],
  checks = [...h.map((x) => x + '00'), '000000011'];
const common = { id: 'r0', maximumUnknownErrors: 1, durationTicks: 1 };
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
  minimumSuccessNumerator: 7,
  maximumDeclaredProofRegions: 300,
  maximumDeclaredRankWork: 300000,
};
const base = [{ roundIndex: 0, observedErasures: [], reload: [] }];
const r = {
  model,
  candidates: [
    { id: 'partial', policy: base },
    { id: 'covered', policy: [...base, { roundIndex: 0, observedErasures: [8], reload: [8] }] },
  ],
  maximumMenuDeclaredRegions: 600,
  maximumMenuDeclaredRankWork: 600000,
};
test('independent finite policy comparison selects stronger proved lower chance mass with original common observation policy', () => {
  const p = selectCssLossScenarioPolicyMenu(r);
  assert.equal(p.status, 'selected-certified-css-loss-scenario-policy');
  assert.equal(p.certificate?.selected?.id, 'covered');
  assert.equal(p.certificate?.selected?.lowerNumerator, 8);
  assert.equal(
    verifyCssLossScenarioPolicyMenu(r, p).status,
    'verified-css-loss-scenario-policy-menu',
  );
  if (!p.certificate) return;
  assert.equal(
    verifyCssLossScenarioPolicyMenu(r, {
      ...p,
      certificate: { ...p.certificate, selected: p.certificate.rows[1]! },
    }).status,
    'proof-mismatch',
  );
});
