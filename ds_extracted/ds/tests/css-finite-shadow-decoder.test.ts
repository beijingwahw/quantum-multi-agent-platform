import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeCssFiniteShadow } from '../src/research/css-finite-shadow-decoder.js';
const r = {
  qubits: 3,
  checkRows: ['110', '011'],
  dataScale: 2,
  syndromeScale: 2,
  maximumDataCloseness: 1,
  measuredSyndromes: ['00', '10', '01', '11'],
  maxConnectedSubsets: 100,
  maxGraphWork: 1000,
  maxShadowWork: 10000,
};
test('finite binary shadow decoder minimizes data closeness and exact syndrome adjustment', () => {
  const p = decodeCssFiniteShadow(r);
  assert.equal(p.status, 'decoded-exact-finite');
  assert.equal(p.certificate?.syndromeCandidates, 4);
  assert.deepEqual(
    p.certificate?.rows.map((x) => x.dataCorrection),
    ['000', '100', '001', '010'],
  );
  assert.ok(p.certificate?.rows.every((x) => x.syndromeCorrectionCloseness === 0));
  const zero = decodeCssFiniteShadow({ ...r, maximumDataCloseness: 0 });
  assert.equal(zero.certificate?.syndromeCandidates, 1);
  assert.equal(zero.certificate?.rows[3]?.syndromeCorrectionCloseness, 2);
  assert.equal(zero.certificate?.rows[3]?.dataCorrection, '000');
  assert.equal(
    decodeCssFiniteShadow({ ...r, maxShadowWork: 1 }).status,
    'shadow-work-budget-exhausted',
  );
});
test('redundant check invalid measured syndrome chooses only realizable candidate syndrome', () => {
  const p = decodeCssFiniteShadow({
    ...r,
    checkRows: ['110', '011', '101'],
    measuredSyndromes: ['100'],
    syndromeScale: 3,
  });
  assert.equal(p.certificate?.rows[0]?.adjustedSyndrome, '000');
  assert.equal(p.certificate?.rows[0]?.syndromeCorrectionCloseness, 1);
});
