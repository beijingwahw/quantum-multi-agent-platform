import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyPassiveMidpointLoss } from '../src/research/passive-midpoint-loss-ledger.js';
const c = (r: number, i = 0, d = 1) => ({
  realNumerator: r,
  imaginaryNumerator: i,
  denominator: d,
});
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const duration = { numerator: 1, denominator: 1 };
test('noncommuting transport and rank-one damping has an exact rational energy-loss record', () => {
  const request = {
    initial: [c(1), c(0)],
    steps: [
      {
        duration,
        hamiltonian: [
          [c(0), c(1)],
          [c(1), c(0)],
        ],
        lossFactor: [[c(1), c(0)]],
      },
    ],
    maxRationalBits: 256,
    maxWork: 10000,
  };
  const result = certifyPassiveMidpointLoss(request);
  assert.equal(result.status, 'exact-discrete-passivity');
  assert.deepEqual(result.trajectory?.endpoint, [
    { realNumerator: '1', imaginaryNumerator: '0', denominator: '7' },
    { realNumerator: '0', imaginaryNumerator: '-4', denominator: '7' },
  ]);
  assert.deepEqual(result.trajectory?.totalLostSquaredNorm, f(32, 49));
  assert.deepEqual(result.trajectory?.finalSquaredNorm, f(17, 49));
  assert.equal(
    certifyPassiveMidpointLoss({ ...request, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
  assert.throws(
    () =>
      certifyPassiveMidpointLoss({
        ...request,
        steps: [
          {
            ...request.steps[0]!,
            hamiltonian: [
              [c(0), c(1)],
              [c(0), c(0)],
            ],
          },
        ],
      }),
    /Hermitian/,
  );
});
test('time-varying coherent plus dissipative stages telescope for 24 rational cases, including complete loss and no loss', () => {
  for (let i = 1; i <= 24; i++) {
    const initial = [c(i, 1, 25), c(1, -i, 25)];
    const coherent = {
      duration: { numerator: i, denominator: 25 },
      hamiltonian: [
        [c(0), c(0, 1)],
        [c(0, -1), c(0)],
      ],
      lossFactor: [],
    };
    const damping = {
      duration: { numerator: 2, denominator: 1 },
      hamiltonian: [
        [c(0), c(0)],
        [c(0), c(0)],
      ],
      lossFactor: [
        [c(1), c(0)],
        [c(0), c(1)],
      ],
    };
    const result = certifyPassiveMidpointLoss({
      initial,
      steps: [coherent, damping],
      maxRationalBits: 512,
      maxWork: 10000,
    });
    assert.equal(result.status, 'exact-discrete-passivity');
    assert.deepEqual(result.trajectory?.steps[0]?.lostSquaredNorm, f(0));
    assert.deepEqual(result.trajectory?.finalSquaredNorm, f(0));
    assert.deepEqual(
      result.trajectory?.initialSquaredNorm,
      result.trajectory?.totalLostSquaredNorm,
    );
  }
});
