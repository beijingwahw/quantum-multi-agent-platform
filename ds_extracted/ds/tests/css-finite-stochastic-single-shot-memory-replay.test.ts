import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCssFiniteStochasticSingleShotMemory } from '../src/research/css-finite-stochastic-single-shot-memory.js';
import { verifyCssFiniteStochasticSingleShotMemory } from '../src/research/css-finite-stochastic-single-shot-memory-replay.js';
const r = {
  qubits: 3,
  checkRows: ['110', '011'],
  stabilizerRows: [],
  decoder: [
    { syndrome: '00', correction: '000' },
    { syndrome: '10', correction: '100' },
    { syndrome: '11', correction: '010' },
    { syndrome: '01', correction: '001' },
  ],
  rounds: 2,
  dataFlip: { numerator: '1', denominator: '10' },
  syndromeFlip: { numerator: '1', denominator: '10' },
  maxIntegerBits: 1024,
  maxCensusStates: 100,
  maxTransitions: 10000,
};
test('independent full physical distribution replays quotient memory round probabilities and detects forged failure', () => {
  const p = evaluateCssFiniteStochasticSingleShotMemory(r);
  assert.equal(
    verifyCssFiniteStochasticSingleShotMemory(r, p, 10000).status,
    'verified-exact-finite',
  );
  assert.equal(
    verifyCssFiniteStochasticSingleShotMemory(r, p, 1).status,
    'physical-memory-replay-budget-exhausted',
  );
  const cost = structuredClone(p);
  if (cost.certificate === null) throw new Error('missing fixture');
  cost.certificate.rounds[0]!.expectedCorrectionWeight = { numerator: '0', denominator: '1' };
  assert.equal(verifyCssFiniteStochasticSingleShotMemory(r, cost, 10000).status, 'proof-mismatch');
  const first = structuredClone(p);
  if (first.certificate === null) throw new Error('missing fixture');
  first.certificate.rounds[1]!.firstPassageTerminalFailure = { numerator: '0', denominator: '1' };
  assert.equal(verifyCssFiniteStochasticSingleShotMemory(r, first, 10000).status, 'proof-mismatch');
  const bad = structuredClone(p);
  if (bad.certificate === null) throw new Error('missing fixture');
  bad.certificate.rounds[1]!.logicalFailure = { numerator: '0', denominator: '1' };
  assert.equal(verifyCssFiniteStochasticSingleShotMemory(r, bad, 10000).status, 'proof-mismatch');
});
test('independent physical replay corroborates quotient compression with a nontrivial stabilizer', () => {
  const q = {
    ...r,
    checkRows: ['110'],
    stabilizerRows: ['001'],
    decoder: [
      { syndrome: '0', correction: '000' },
      { syndrome: '1', correction: '100' },
    ],
  };
  const p = evaluateCssFiniteStochasticSingleShotMemory(q);
  assert.equal(p.certificate?.residualQuotientCosets, 4);
  assert.equal(
    verifyCssFiniteStochasticSingleShotMemory(q, p, 10000).status,
    'verified-exact-finite',
  );
});
