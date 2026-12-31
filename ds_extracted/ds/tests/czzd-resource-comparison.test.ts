import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareCzzdResourceBounds,
  type CzzdComparisonRequest,
} from '../src/research/czzd-resource-comparison.js';
const f = (p: number, q = 1) => ({ numerator: String(p), denominator: String(q) });
const base: CzzdComparisonRequest = {
  contextId: 'matched',
  targetFamilyDigest: 'su8',
  nativePrimitiveDigest: 'triangular-parallel',
  independentParallelZz: true,
  serialGateCountLowerBound: 19,
  layerDurationUpper: 2,
  localLayerDurationUpper: 0,
  serialGateDurationLower: 1,
  compilationErrorUpper: f(0),
  parallelRegisterInfidelityUpper: f(1, 100),
  serialPairInfidelity: f(1, 200),
  localInfidelityUpper: f(0),
  noiseModel: 'memoryless-full-register-depolarization',
  maxRationalBits: 4096,
};
test('conditional time and fidelity gates use full-register normalization, not gate counts or mismatched error metrics', () => {
  const result = compareCzzdResourceBounds(base);
  assert.equal(result.strictTimeCondition, true);
  assert.equal(result.strictFidelityCondition, true);
  assert.deepEqual(result.registerSerialInfidelity, f(1, 180));
  assert.equal(
    compareCzzdResourceBounds({ ...base, localLayerDurationUpper: 1 }).strictTimeCondition,
    false,
  );
  assert.equal(
    compareCzzdResourceBounds({ ...base, independentParallelZz: false }).strictTimeCondition,
    false,
  );
  assert.equal(
    compareCzzdResourceBounds({ ...base, independentParallelZz: false }).strictFidelityCondition,
    false,
  );
  const pauli = compareCzzdResourceBounds({
    ...base,
    noiseModel: 'memoryless-correlated-within-layer-pauli',
  });
  assert.equal(pauli.strictFidelityCondition, true);
  assert.equal(
    compareCzzdResourceBounds({
      ...base,
      noiseModel: 'memoryless-correlated-within-layer-pauli',
      serialPairInfidelity: f(4, 5),
    }).strictFidelityCondition,
    false,
  );
  assert.throws(
    () => compareCzzdResourceBounds({ ...base, serialPairInfidelity: f(4, 5) }),
    /domain/,
  );
});
test('64 independent numerical formula crosschecks for both model bounds, including nonzero compilation error', () => {
  const val = (x: { numerator: string; denominator: string }) =>
    Number(x.numerator) / Number(x.denominator);
  for (let i = 1; i <= 32; i++)
    for (const model of [
      'memoryless-full-register-depolarization',
      'memoryless-correlated-within-layer-pauli',
    ] as const) {
      const A = i / 1000,
        C = (33 - i) / 2000,
        K = i / 10000,
        d = i / 1000,
        h = (1 - (d * d) / 2) ** 2;
      const r = compareCzzdResourceBounds({
        ...base,
        noiseModel: model,
        parallelRegisterInfidelityUpper: f(i, 1000),
        serialPairInfidelity: f(33 - i, 2000),
        localInfidelityUpper: f(i, 10000),
        compilationErrorUpper: f(i, 1000),
      });
      const dep = model === 'memoryless-full-register-depolarization';
      const L = dep
        ? 1 / 8 + (1 - (8 * A) / 7) ** 8 * (1 - (8 * K) / 7) ** 9 * (h - 1 / 8)
        : h * (1 - (9 * A) / 8) ** 8 * (1 - (3 * K) / 2) ** 27;
      const B = dep
        ? (12 + 60 * (1 - (4 * C) / 3) ** 19) / 72
        : (40 + 32 * Math.abs(1 - (5 * C) / 2) ** 19) / 72;
      assert.ok(Math.abs(val(r.parallelWorstCaseFidelityLower) - L) < 1e-13);
      assert.ok(Math.abs(val(r.serialWorstCaseFidelityUpper) - B) < 1e-13);
    }
});
