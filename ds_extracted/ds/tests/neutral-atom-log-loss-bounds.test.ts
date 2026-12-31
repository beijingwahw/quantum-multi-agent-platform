import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  boundNeutralAtomLogLoss as bound,
  type NeutralAtomLogLossBoundsRequest,
} from '../src/research/neutral-atom-log-loss-bounds.js';
const p = (n: number, d: number) => ({
  lower: { numerator: n, denominator: d },
  upper: { numerator: n, denominator: d },
});
const r: NeutralAtomLogLossBoundsRequest = {
  contextId: 'rational',
  costScale: 1000000000,
  seriesTerms: 30,
  transferFidelity: p(1, 2),
  czFidelity: p(1, 1),
  cczFidelity: p(99, 100),
  coherenceTimeTicks: { lower: 1000, upper: 2000 },
};
test('directed log loss encloses known half fidelity, exact unity and inverse coherence time', () => {
  const a = bound(r);
  assert.ok(Number(a.transfer.lowerUnits) / 1e9 <= Math.LN2);
  assert.ok(Number(a.transfer.upperUnits) / 1e9 >= Math.LN2);
  assert.deepEqual(a.cz, { lowerUnits: '0', upperUnits: '0' });
  assert.deepEqual(a.atomTick, { lowerUnits: '500000', upperUnits: '1000000' });
  assert.equal(a.hardwareCalibrationProved, false);
});
test('100 rational fidelity intervals enclose independent numerical logarithms including tiny probabilities', () => {
  for (let i = 1; i <= 100; i++) {
    const d = 1 + i * 1000003,
      n = 1 + ((i * 7919) % d);
    const q = { lower: { numerator: 1, denominator: d }, upper: { numerator: n, denominator: d } };
    const a = bound({ ...r, transferFidelity: q }).transfer;
    assert.ok(Number(a.lowerUnits) / 1e9 <= -Math.log(n / d));
    assert.ok(Number(a.upperUnits) / 1e9 >= Math.log(d));
  }
  assert.throws(() => bound({ ...r, transferFidelity: p(0, 1) }), /probability/);
});
