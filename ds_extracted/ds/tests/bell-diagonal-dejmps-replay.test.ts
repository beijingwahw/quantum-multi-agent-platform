import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateBellDiagonalDejmps,
  type BellDiagonalDejmpsRequest,
} from '../src/research/bell-diagonal-dejmps.js';
import {
  evaluateBellDiagonalDejmpsIndependently,
  verifyBellDiagonalDejmps,
} from '../src/research/bell-diagonal-dejmps-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('explicit independent four-bin DEJMPS formulas match all 16 pure joint Bell pairs and mixed joint distributions', () => {
  for (let a = 0; a < 4; a++)
    for (let b = 0; b < 4; b++) {
      const control = [
        f(a === 0 ? 1 : 0),
        f(a === 1 ? 1 : 0),
        f(a === 2 ? 1 : 0),
        f(a === 3 ? 1 : 0),
      ] as const;
      const target = [
        f(b === 0 ? 1 : 0),
        f(b === 1 ? 1 : 0),
        f(b === 2 ? 1 : 0),
        f(b === 3 ? 1 : 0),
      ] as const;
      const r: BellDiagonalDejmpsRequest = {
        inputs: { independence: 'independent', control, target },
        maxIntegerBits: 256,
      };
      const e = evaluateBellDiagonalDejmps(r);
      assert.deepEqual(evaluateBellDiagonalDejmpsIndependently(r), e);
      assert.equal(verifyBellDiagonalDejmps(r, e).valid, true);
    }
  const r: BellDiagonalDejmpsRequest = {
    inputs: {
      independence: 'declared-joint',
      joint: [
        [f(1, 4), f(0), f(0), f(1, 4)],
        [f(0), f(0), f(1, 4), f(0)],
        [f(0), f(0), f(0), f(0)],
        [f(0), f(0), f(0), f(1, 4)],
      ],
    },
    maxIntegerBits: 256,
  };
  const e = evaluateBellDiagonalDejmps(r);
  assert.equal(verifyBellDiagonalDejmps(r, e).valid, true);
  assert.equal(verifyBellDiagonalDejmps(r, { ...e, successProbability: f(0) }).valid, false);
});
