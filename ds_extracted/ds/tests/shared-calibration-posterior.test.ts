import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  inferSharedCalibrationPosterior as infer,
  type CalibrationPosteriorRequest,
} from '../src/core/qpu/shared-calibration-posterior.js';
const h = (id: string, alpha: number, beta: number) => ({
  id,
  priorWeight: 1,
  calibration: [{ calibrationId: 'batch', alpha, beta }],
});
const r: CalibrationPosteriorRequest = {
  contextId: 'classifier',
  observations: [{ calibrationId: 'batch', ones: 10, zeros: 0 }],
  hypotheses: [h('zero', 1, 4), h('one', 4, 1)],
  targetHypothesisId: 'one',
  thresholdNumerator: 999,
  thresholdDenominator: 1000,
  maxRationalBits: 4096,
};
const s = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('shared beta uncertainty can invalidate a mean plug-in threshold pass', () => {
  const result = infer(r);
  assert.equal(result.targetIntegratedAdmitted, false);
  assert.equal(result.targetPlugInAdmitted, true);
  assert.deepEqual(result.hypotheses[1]?.integratedLikelihood, s(2, 7));
  assert.deepEqual(result.hypotheses[0]?.integratedLikelihood, s(1, 1001));
  assert.deepEqual(result.hypotheses[1]?.integratedPosterior, s(286, 287));
});
test('split observations with same calibration context must combine before integration', () => {
  const split = infer({
    ...r,
    observations: [
      { calibrationId: 'batch', ones: 4, zeros: 0 },
      { calibrationId: 'batch', ones: 6, zeros: 0 },
    ],
  });
  assert.deepEqual(split, infer(r));
  const independent = infer({
    ...r,
    observations: [
      { calibrationId: 'a', ones: 4, zeros: 0 },
      { calibrationId: 'b', ones: 6, zeros: 0 },
    ],
    hypotheses: r.hypotheses.map((h) => ({
      ...h,
      calibration: ['a', 'b'].map((calibrationId) => ({ ...h.calibration[0]!, calibrationId })),
    })),
  });
  assert.equal(independent.targetIntegratedAdmitted, true);
});
test('exact integer beta integrals agree with direct factorial quotients over 40 finite counts', () => {
  const fact = (n: number) => {
    let a = 1n;
    for (let k = 2; k <= n; k++) a *= BigInt(k);
    return a;
  };
  for (let k = 0; k < 40; k++) {
    const ones = k % 8,
      zeros = 1 + (k % 5),
      alpha = 1 + (k % 4),
      beta = 1 + (k % 6);
    const v = infer({
      ...r,
      observations: [{ calibrationId: 'batch', ones, zeros }],
      hypotheses: [h('zero', alpha, beta), h('one', 2, 3)],
    }).hypotheses[0]!.integratedLikelihood;
    const N = fact(alpha + ones - 1) * fact(beta + zeros - 1) * fact(alpha + beta - 1),
      D = fact(alpha - 1) * fact(beta - 1) * fact(alpha + beta + ones + zeros - 1);
    assert.equal(BigInt(v.numerator) * D, BigInt(v.denominator) * N);
  }
  assert.throws(() => infer({ ...r, maxRationalBits: 3 }), /budget/);
  assert.throws(
    () => infer({ ...r, observations: [{ calibrationId: 'unknown', ones: 2, zeros: 0 }] }),
    /calibration/,
  );
});
