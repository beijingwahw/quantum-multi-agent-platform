import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyProjectedOdeHistorySystem } from '../src/research/projected-ode-history-system.js';
import { verifyProjectedOdeHistorySystem } from '../src/research/projected-ode-history-system-replay.js';
const z = (n: number, d = 1) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: d });
test('independent forward products replay noncommuting block inverse and reject forged terminal', () => {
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
    p = certifyProjectedOdeHistorySystem(r),
    q = verifyProjectedOdeHistorySystem(r, p);
  assert.equal(q.status, 'verified-exact-projected-ODE-history-system');
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing history');
  bad.certificate.terminal[0] = z(0);
  assert.equal(verifyProjectedOdeHistorySystem(r, bad).status, 'proof-mismatch');
});
