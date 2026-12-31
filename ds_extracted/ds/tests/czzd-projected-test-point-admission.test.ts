import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admitCzzdProjectedTestPoint } from '../src/research/czzd-projected-test-point-admission.js';
const approximation = Array.from({ length: 8 }, (_, i) =>
  Array.from({ length: 8 }, (_, j) => ({
    realNumerator: i === j ? '1' : '0',
    imaginaryNumerator: '0',
    denominator: '1',
  })),
);
test('matching projected input and congruent dyadic point bind all C22 numerical regularity residues', () => {
  const r = {
    basis: {
      projection: { approximation, fractionalGridBits: 8, maxRationalBits: 4096 },
      maxReferenceTransitions: 1_000_000,
      maxProjectionTransitions: 20_000,
    },
    testPoint: {
      proposed: { numerator: '0', denominator: '1' },
      fractionalBits: 12,
      maxRationalBits: 1024,
    },
  };
  const p = admitCzzdProjectedTestPoint(r);
  assert.equal(p.status, 'projected-C22-test-point-modular-premise-admitted');
  assert.equal(p.certificate?.regularityPremiseOfPublishedC22Established, true);
  assert.equal(p.certificate?.realRootSignsEvaluated, false);
});
