import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExactPassiveMidpointLedger } from '../src/research/exact-passive-midpoint-ledger.js';
const c = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator,
  imaginaryNumerator,
  denominator,
});
const s = (realNumerator: number, imaginaryNumerator = 0, denominator = 1) => ({
  realNumerator: String(realNumerator),
  imaginaryNumerator: String(imaginaryNumerator),
  denominator: String(denominator),
});
const loss = {
  transport: [[c(0)]],
  dissipationFactor: [[c(1)]],
  stepNumerator: 1,
  stepDenominator: 1,
};
test('two scalar passive steps telescope exact accumulated loss on the original input', () => {
  const r = certifyExactPassiveMidpointLedger({
    steps: [loss, loss],
    maxRationalBits: 256,
    maxWork: 1000,
  });
  assert.equal(r.status, 'certified');
  assert.deepEqual(r.certificate?.propagator, [[s(1, 0, 9)]]);
  assert.deepEqual(
    r.certificate?.losses.map((x) => x.lossMap),
    [[[s(2, 0, 3)]], [[s(2, 0, 9)]]],
  );
  assert.deepEqual(r.certificate?.totalLossGram, [[s(80, 0, 81)]]);
});
test('time order and changing noncommuting loss factors are retained', () => {
  const a = {
      ...loss,
      transport: [
        [c(0), c(1)],
        [c(1), c(0)],
      ],
      dissipationFactor: [[c(1), c(0)]],
    },
    b = {
      ...loss,
      transport: [
        [c(0), c(0)],
        [c(0), c(0)],
      ],
      dissipationFactor: [[c(0), c(1)]],
    };
  const r = { steps: [a, b], maxRationalBits: 512, maxWork: 10000 };
  const forward = certifyExactPassiveMidpointLedger(r),
    reverse = certifyExactPassiveMidpointLedger({ ...r, steps: [b, a] });
  assert.equal(forward.status, 'certified');
  assert.equal(reverse.status, 'certified');
  assert.notDeepEqual(forward.certificate?.propagator, reverse.certificate?.propagator);
  assert.deepEqual(forward.certificate?.propagator, [
    [s(1, 0, 7), s(0, -4, 7)],
    [s(0, -4, 21), s(5, 0, 21)],
  ]);
  assert.equal(
    certifyExactPassiveMidpointLedger({ ...r, maxWork: 1 }).status,
    'work-budget-exhausted',
  );
});

test('lossless stages keep an empty loss map and exact zero Gram', () => {
  const r = certifyExactPassiveMidpointLedger({
    steps: [{ ...loss, dissipationFactor: [] }],
    maxRationalBits: 256,
    maxWork: 1000,
  });
  assert.deepEqual(r.certificate?.losses[0]?.lossMap, []);
  assert.deepEqual(r.certificate?.totalLossGram, [[s(0)]]);
});
