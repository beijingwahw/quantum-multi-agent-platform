import test from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyProjectiveReferenceCompatibility as certify,
  evaluateProjectiveProbeCompatibility as evaluate,
} from '../src/research/projective-estimation-compatibility.js';
const z = (re: number, im = 0, den = 1) => ({
  realNumerator: re,
  imaginaryNumerator: im,
  denominator: den,
});
const base = {
  gram: [
    [z(1), z(1, 0, 2)],
    [z(1, 0, 2), z(1)],
  ],
  referenceAvailable: true,
  maxIntegerBits: 1024,
};
test('reference weight exactly one third realizes compatible two projective generators at the special overlap', () => {
  const r = certify(base);
  assert.equal(r.status, 'fully-compatible');
  assert.deepEqual(r.probe?.referenceWeight, { numerator: '1', denominator: '3' });
  assert.equal(r.probe?.fullCompatibility, true);
  assert.deepEqual(r.probe?.qfim, [
    [
      { numerator: '1', denominator: '1' },
      { numerator: '0', denominator: '1' },
    ],
    [
      { numerator: '0', denominator: '1' },
      { numerator: '1', denominator: '1' },
    ],
  ]);
  assert.equal(certify({ ...base, referenceAvailable: false }).status, 'reference-required');
});
test('equal overlap magnitude is insufficient if a genuine complex cycle phase cannot be gauged out', () => {
  const frustrated = [
    [z(1), z(1, 0, 2), z(1, 0, 2)],
    [z(1, 0, 2), z(1), z(0, 1, 2)],
    [z(1, 0, 2), z(0, -1, 2), z(1)],
  ];
  const r = certify({ ...base, gram: frustrated });
  assert.equal(r.status, 'incompatible-single-reference-probe');
  assert.equal(r.reason, 'incompatible-cycle-phase');
  const valid = [
    [z(1), z(0, -1, 2), z(-1, 0, 2)],
    [z(0, 1, 2), z(1), z(0, -1, 2)],
    [z(-1, 0, 2), z(0, 1, 2), z(1)],
  ];
  const gauged = certify({ ...base, gram: valid });
  assert.equal(gauged.status, 'fully-compatible');
  assert.deepEqual(gauged.probe?.referenceWeight, { numerator: '1', denominator: '4' });
});
test('explicit probe overlap separates all three conditions and rejects impossible normalization', () => {
  const r = evaluate({ ...base, overlaps: [z(1, 0, 2), z(0, 1, 2)] });
  assert.equal(r.probeConditionSatisfied, false);
  assert.equal(r.statisticalConditionSatisfied, false);
  assert.equal(r.measurementConditionSatisfied, false);
  assert.throws(() => evaluate({ ...base, overlaps: [z(1), z(-1)] }), /normalized reference/);
  assert.throws(
    () =>
      certify({
        ...base,
        gram: [
          [z(1), z(1)],
          [z(1), z(1)],
        ],
      }),
    /positive definite/,
  );
});
