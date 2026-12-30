import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyPassiveMidpointPiecewiseError } from '../src/research/exact-passive-midpoint-error.js';
import { boundPassiveMidpointError } from '../src/research/passive-midpoint-error-bound.js';
const c = (realNumerator: number, imaginaryNumerator = 0) => ({
  realNumerator,
  imaginaryNumerator,
  denominator: 1,
});
const r = {
  steps: [
    { transport: [[c(0)]], dissipationFactor: [[c(1)]], stepNumerator: 1, stepDenominator: 2 },
  ],
  maxRationalBits: 256,
  maxWork: 1000,
};
test('rational local midpoint error bounds exact scalar loss and refine cubically', () => {
  const e = certifyPassiveMidpointPiecewiseError(r);
  assert.equal(e.status, 'certified');
  assert.deepEqual(e.certificate?.perStep[0]?.generatorNormUpper, {
    numerator: '1',
    denominator: '1',
  });
  assert.deepEqual(e.certificate?.cumulativeOperatorNormErrorUpper, {
    numerator: '5',
    denominator: '96',
  });
  assert.ok(Math.abs(Math.exp(-0.5) - 0.6) < 5 / 96);
  const half = { ...r.steps[0]!, stepDenominator: 4 };
  const refined = certifyPassiveMidpointPiecewiseError({ ...r, steps: [half, half] });
  assert.deepEqual(refined.certificate?.cumulativeOperatorNormErrorUpper, {
    numerator: '5',
    denominator: '384',
  });
  assert.ok(Math.abs(Math.exp(-0.5) - 49 / 81) < 5 / 384);
});
test('zero generator exact and large step triangle bound remains finite', () => {
  const step = r.steps[0]!;
  const zero = certifyPassiveMidpointPiecewiseError({
    ...r,
    steps: [{ ...step, dissipationFactor: [[c(0)]] }],
  });
  assert.deepEqual(zero.certificate?.cumulativeOperatorNormErrorUpper, {
    numerator: '0',
    denominator: '1',
  });
  const big = certifyPassiveMidpointPiecewiseError({
    ...r,
    steps: [{ ...step, stepNumerator: 10 }],
  });
  assert.deepEqual(big.certificate?.cumulativeOperatorNormErrorUpper, {
    numerator: '2',
    denominator: '1',
  });
  assert.equal(
    certifyPassiveMidpointPiecewiseError({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
});

test('exact combined-generator norm can tighten the existing separate H and C bound', () => {
  const step = {
    transport: [
      [c(0), c(0, 1)],
      [c(0, -1), c(0)],
    ],
    dissipationFactor: [
      [c(1), c(1)],
      [c(1), c(-1)],
    ],
    stepNumerator: 1,
    stepDenominator: 4,
  };
  const options = { maxRationalBits: 512, maxWork: 10000 };
  const combined = certifyPassiveMidpointPiecewiseError({ ...options, steps: [step] });
  const separate = boundPassiveMidpointError({
    trajectory: {
      ...options,
      initial: [c(1), c(0)],
      steps: [
        {
          duration: { numerator: 1, denominator: 4 },
          hamiltonian: step.transport,
          lossFactor: step.dissipationFactor,
        },
      ],
    },
    tolerance: { numerator: 1, denominator: 1 },
  });
  const a = combined.certificate?.cumulativeOperatorNormErrorUpper,
    b = separate.bound?.operatorErrorUpper;
  assert.ok(a && b);
  assert.ok(
    BigInt(a.numerator) * BigInt(b.denominator) < BigInt(b.numerator) * BigInt(a.denominator),
  );
});
