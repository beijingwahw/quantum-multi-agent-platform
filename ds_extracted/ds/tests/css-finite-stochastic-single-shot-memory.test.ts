import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCssFiniteStochasticSingleShotMemory } from '../src/research/css-finite-stochastic-single-shot-memory.js';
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
  syndromeFlip: { numerator: '0', denominator: '1' },
  maxIntegerBits: 1024,
  maxCensusStates: 100,
  maxTransitions: 10000,
};
test('exact finite repetition memory recovers one-round majority failure and two-round logical parity law', () => {
  const p = evaluateCssFiniteStochasticSingleShotMemory(r);
  assert.equal(p.status, 'evaluated-exact-finite');
  assert.deepEqual(
    p.certificate?.rounds.map((x) => x.logicalFailure),
    [
      { numerator: '7', denominator: '250' },
      { numerator: '1701', denominator: '31250' },
    ],
  );
  assert.deepEqual(
    p.certificate?.rounds.map((x) => x.firstPassageTerminalFailure),
    [
      { numerator: '7', denominator: '250' },
      { numerator: '3451', denominator: '62500' },
    ],
  );
  assert.ok(p.certificate?.rounds.every((x) => x.nonzeroSyndrome.numerator === '0'));
  assert.deepEqual(
    p.certificate?.rounds.map((x) => x.expectedCorrectionWeight),
    [
      { numerator: '27', denominator: '100' },
      { numerator: '27', denominator: '100' },
    ],
  );
  const zero = evaluateCssFiniteStochasticSingleShotMemory({
    ...r,
    dataFlip: { numerator: '0', denominator: '1' },
    syndromeFlip: { numerator: '1', denominator: '2' },
  });
  assert.equal(zero.status, 'evaluated-exact-finite');
  assert.equal(
    evaluateCssFiniteStochasticSingleShotMemory({ ...r, maxTransitions: 1 }).status,
    'memory-arithmetic-or-transition-budget-exhausted',
  );
});
