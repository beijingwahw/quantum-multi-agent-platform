import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeTwoActionRobustBellChoice,
  type TwoActionRobustObliviousBellChoiceRequest,
} from '../src/research/two-action-robust-oblivious-bell-choice.js';
import { verifyTwoActionRobustBellChoice } from '../src/research/two-action-robust-oblivious-bell-choice-replay.js';
const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
const r: TwoActionRobustObliviousBellChoiceRequest = {
  actions: [
    { id: 'L', ticks: 1, physicalQubits: 1 },
    { id: 'R', ticks: 1, physicalQubits: 1 },
  ],
  scenarios: [
    { id: 'S_L', successByAction: [f(1), f(0)] },
    { id: 'S_R', successByAction: [f(0), f(1)] },
  ],
  maximumTicks: 1,
  maximumQubitTicks: 1,
  maximumPhysicalQubits: 1,
  scenarioSelection: 'oblivious-to-random-ticket',
  maxRationalBits: 256,
};
test('nonanticipative one-shot deterministic worst zero, oblivious random mix one-half, ticket-aware worst zero', () => {
  const p = optimizeTwoActionRobustBellChoice(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.obliviousOptimalFirstActionProbability, {
    numerator: '1',
    denominator: '2',
  });
  assert.deepEqual(p.certificate.obliviousWorstScenarioGuarantee, {
    numerator: '1',
    denominator: '2',
  });
  assert.deepEqual(p.certificate.ticketAwareWorstScenarioGuarantee, {
    numerator: '0',
    denominator: '1',
  });
  assert.equal(
    verifyTwoActionRobustBellChoice(r, p).status,
    'verified-two-action-robust-Bell-choice',
  );
  const aware = { ...r, scenarioSelection: 'can-observe-random-ticket' as const };
  assert.deepEqual(
    optimizeTwoActionRobustBellChoice(aware).certificate?.selectedWorstScenarioGuarantee,
    { numerator: '0', denominator: '1' },
  );
  const bad = structuredClone(p);
  bad.certificate.obliviousWorstScenarioGuarantee.numerator = '2';
  assert.equal(verifyTwoActionRobustBellChoice(r, bad).status, 'proof-mismatch');
  const q = { ...r, actions: [r.actions[0], { ...r.actions[1], ticks: 2 }] as const },
    only = optimizeTwoActionRobustBellChoice(q);
  assert.deepEqual(only.certificate?.selectedFirstActionProbability, {
    numerator: '1',
    denominator: '1',
  });
  assert.equal(
    verifyTwoActionRobustBellChoice(q, only).status,
    'verified-two-action-robust-Bell-choice',
  );
});
