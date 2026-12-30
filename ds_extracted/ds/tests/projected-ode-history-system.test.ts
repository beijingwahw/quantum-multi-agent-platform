import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedOdeHistorySystem } from '../src/research/projected-ode-history-system.js';
const z = (n: number, d = 1) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: d });
test('block bidiagonal projected history solves noncommuting discrete propagators in actual temporal order', () => {
  const r = {
      transitionMatrices: [
        [
          [z(1), z(1)],
          [z(0), z(1)],
        ],
        [
          [z(1), z(0)],
          [z(1), z(1)],
        ],
      ],
      initial: [z(0), z(1)],
      initialScale: { numerator: '2', denominator: '1' },
      terminalAmplification: { numerator: '3', denominator: '1' },
      maxIntegerBits: 128,
    },
    p = certifyProjectedOdeHistorySystem(r);
  assert.equal(p.status, 'certified-exact-projected-ODE-history-system');
  assert.deepEqual(p.certificate?.terminal, [
    { realNumerator: '1', imaginaryNumerator: '0', denominator: '1' },
    { realNumerator: '2', imaginaryNumerator: '0', denominator: '1' },
  ]);
  assert.equal(p.certificate?.systemDimension, 6);
  assert.deepEqual(p.certificate?.terminalNormSquared, { numerator: '5', denominator: '1' });
  assert.equal(p.certificate?.discretizationErrorCertified, false);
});
