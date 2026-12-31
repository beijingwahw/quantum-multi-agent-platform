import { verifyComplexDephasingOneBitPartition } from '../src/research/complex-dephasing-one-bit-partition-proof-replay.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyComplexDephasingOneBitPartition } from '../src/research/complex-dephasing-one-bit-partition-proof.js';
const z = (n: number, d = 1) => ({ realNumerator: n, imaginaryNumerator: 0, denominator: d }),
  f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('complete complex one-bit partition proof certifies benefit from opposite-phase recovery cells', () => {
  const I = [
      [z(1), z(0)],
      [z(0), z(1)],
    ],
    plus = [
      [z(1), z(1)],
      [z(1), z(1)],
    ],
    minus = [
      [z(1), z(-1)],
      [z(-1), z(1)],
    ],
    r = {
      labels: [
        {
          id: 'p',
          weightedCorrelation: [
            [z(1, 2), z(1, 2)],
            [z(1, 2), z(1, 2)],
          ],
        },
        {
          id: 'm',
          weightedCorrelation: [
            [z(1, 2), z(-1, 2)],
            [z(-1, 2), z(1, 2)],
          ],
        },
      ],
      candidates: [
        { mask: 0, cells: [{ primalCorrelation: I, dualDiagonal: [f(1), f(1)] }] },
        {
          mask: 2,
          cells: [
            { primalCorrelation: plus, dualDiagonal: [f(1), f(1)] },
            { primalCorrelation: minus, dualDiagonal: [f(1), f(1)] },
          ],
        },
      ],
      maxPartitions: 2,
      maxIntegerBits: 128,
    },
    p = certifyComplexDephasingOneBitPartition(r);
  assert.equal(p.status, 'certified-optimal-complex-dephasing-one-bit-partition');
  assert.equal(p.certificate?.selectedMask, 2);
  assert.deepEqual(p.certificate?.exactGlobalOptimum, f(1));
  assert.equal(
    verifyComplexDephasingOneBitPartition(r, p).certificate?.exactGlobalOptimum?.numerator,
    '1',
  );
  const bad = structuredClone(p);
  if (!bad.certificate) throw new Error('missing proof');
  bad.certificate.rows.pop();
  assert.equal(verifyComplexDephasingOneBitPartition(r, bad).status, 'proof-mismatch');
  assert.equal(
    certifyComplexDephasingOneBitPartition({ ...r, candidates: r.candidates.slice(0, 1) }).status,
    'partition-candidate-proof-menu-incomplete',
  );
});
