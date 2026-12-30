import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedOdeInitialRowScaling } from '../src/research/projected-ode-initial-row-scaling.js';
const z = (n: number) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: 1 });
test('normalized RHS first-row scaling keeps scalar identity terminal sensitivity squared at two', () => {
  for (const [T, s] of [
    [1, 1],
    [4, 2],
    [9, 3],
  ] as const) {
    const r = {
        transitionMatrices: Array.from({ length: T }, () => [[z(1)]]),
        initial: [z(1)],
        terminalAmplification: { numerator: '1', denominator: '1' },
        maxIntegerBits: 128,
      },
      p = certifyProjectedOdeInitialRowScaling(r, { numerator: String(s), denominator: '1' });
    assert.equal(p.status, 'certified-projected-ODE-initial-row-scaling');
    assert.deepEqual(p.certificate?.ordinarySensitivitySquaredUpper, {
      numerator: String(T + 1),
      denominator: '1',
    });
    assert.deepEqual(p.certificate?.scaledSensitivitySquaredUpper, {
      numerator: '2',
      denominator: '1',
    });
    assert.equal(p.certificate?.rhsUnitNorm, true);
  }
});
