import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deriveDelayedLossPriors } from '../src/research/delayed-loss-priors.js';
import { evaluateLossDecoderDecision } from '../src/research/exact-decoder-decision.js';
import {
  evaluateExactLossSyndrome,
  type ExactLossSyndromeRequest,
} from '../src/research/exact-loss-syndrome.js';
const p = (numerator: string, denominator: string) => ({ numerator, denominator });
const fixture: ExactLossSyndromeRequest = {
  contextId: 'dem',
  sourceDemDigest: 'source',
  independenceModel: 'declared-independent-background-and-flags',
  detectorIds: ['d'],
  logicalIds: ['L'],
  mechanisms: [
    { id: 'a', detectorIds: ['d'], logicalIds: [], background: p('1', '10') },
    { id: 'b', detectorIds: ['d'], logicalIds: ['L'], background: p('1', '5') },
  ],
  flags: [],
  observedDetectors: ['d'],
  maxStates: 16,
  maxWork: 1000,
  maxRationalBits: 64,
};
const reference = evaluateExactLossSyndrome(fixture);
const prediction = {
  executionId: 'prediction-1',
  contextId: fixture.contextId,
  modelDigest: reference.modelDigest,
  observedDetectors: reference.observedDetectors,
  logicalOrder: reference.logicalOrder,
  logicalWord: '1',
};
test('distinguishes MAP choice and exact conditional excess risk under matched syndrome evidence', () => {
  const chosen = evaluateLossDecoderDecision(fixture, prediction);
  assert.equal(chosen.status, 'map-optimal');
  assert.deepEqual(chosen.conditionalDecisionRisk, p('4', '13'));
  assert.deepEqual(chosen.excessConditionalRisk, p('0', '1'));
  const other = evaluateLossDecoderDecision(fixture, { ...prediction, logicalWord: '0' });
  assert.equal(other.status, 'suboptimal');
  assert.deepEqual(other.conditionalDecisionRisk, p('9', '13'));
  assert.deepEqual(other.excessConditionalRisk, p('5', '13'));
  assert.throws(
    () => evaluateLossDecoderDecision(fixture, { ...prediction, modelDigest: 'stale' }),
    /mismatch/,
  );
  assert.throws(
    () => evaluateLossDecoderDecision(fixture, { ...prediction, logicalOrder: ['not-L'] }),
    /mismatch/,
  );
});
test('does not promote budget-limited or impossible syndrome posterior', () => {
  const stopped = evaluateLossDecoderDecision({ ...fixture, maxStates: 1 }, prediction);
  assert.equal(stopped.status, 'budget-exceeded');
  assert.equal(stopped.conditionalDecisionRisk, null);
  const impossible = {
    ...fixture,
    mechanisms: fixture.mechanisms.map((m) => ({ ...m, background: p('0', '1') })),
  };
  const r = evaluateExactLossSyndrome(impossible);
  assert.equal(
    evaluateLossDecoderDecision(impossible, { ...prediction, modelDigest: r.modelDigest }).status,
    'impossible-syndrome',
  );
});

test('actual chronological loss priors flow into the syndrome oracle and decision risk without factorizing alternatives', () => {
  const priors = deriveDelayedLossPriors({
    contextId: 'dem',
    flagId: 'atom',
    observedFlag: true,
    sensitivity: { numerator: 1, denominator: 1 },
    falsePositive: { numerator: 0, denominator: 1 },
    maxRationalBits: 64,
    locations: [
      { locationId: 'early', cycle: 1, mechanisms: ['b'], numerator: 1, denominator: 10 },
      { locationId: 'late', cycle: 2, mechanisms: ['a'], numerator: 1, denominator: 5 },
    ],
  });
  const model: ExactLossSyndromeRequest = {
    ...fixture,
    mechanisms: fixture.mechanisms.map((m) => ({ ...m, background: p('0', '1') })),
    flags: [{ contextId: priors.contextId, flagId: priors.flagId, classes: priors.classes! }],
  };
  const exact = evaluateExactLossSyndrome(model);
  assert.deepEqual(exact.evidenceProbability, p('1', '2'));
  assert.deepEqual(exact.logicalPosteriors, [
    { word: '0', probability: p('9', '14') },
    { word: '1', probability: p('5', '14') },
  ]);
  const r = evaluateLossDecoderDecision(model, { ...prediction, modelDigest: exact.modelDigest });
  assert.equal(r.status, 'suboptimal');
  assert.deepEqual(r.conditionalDecisionRisk, p('9', '14'));
  assert.deepEqual(r.excessConditionalRisk, p('2', '7'));
});
