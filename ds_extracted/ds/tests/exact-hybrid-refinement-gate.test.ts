import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideHybridRefinement } from '../src/core/hybrid-refinement-gate.js';
import { exactBinary64Units, roundExactBinary64Units } from '../src/utils/exact-binary64.js';
const cfg = { minVariance: 1, maxQuantumVariables: 15, fallback: 'classical' as const };
const req = { loads: [0, 4], quantumVariables: 3, quantumAvailable: true };
test('finite extreme equal loads stay balanced; nonrepresentable variance and invalid threshold fail closed', () => {
  assert.equal(
    decideHybridRefinement({ ...req, loads: [Number.MAX_VALUE, Number.MAX_VALUE] }, cfg).variance,
    0,
  );
  assert.equal(
    decideHybridRefinement({ ...req, loads: [Number.MAX_VALUE, Number.MAX_VALUE] }, cfg).refine,
    false,
  );
  assert.throws(
    () => decideHybridRefinement({ ...req, loads: [0, Number.MAX_VALUE] }, cfg),
    /variance exceeds/,
  );
  for (const value of [NaN, Infinity, -1])
    assert.throws(
      () => decideHybridRefinement(req, { ...cfg, minVariance: value }),
      /Invalid gate/,
    );
  assert.throws(
    () => decideHybridRefinement({ ...req, loads: new Array<number>(2) }, cfg),
    /Invalid loads/,
  );
});
test('zero variables and perfectly balanced zero-threshold signals do not authorize refinement; fallback is explicit', () => {
  assert.equal(decideHybridRefinement({ ...req, quantumVariables: 0 }, cfg).reason, 'no-variables');
  assert.equal(
    decideHybridRefinement({ ...req, loads: [5, 5] }, { ...cfg, minVariance: 0 }).refine,
    false,
  );
  assert.equal(
    decideHybridRefinement({ ...req, quantumAvailable: false }, { ...cfg, fallback: 'reject' })
      .action,
    'reject',
  );
  assert.equal(decideHybridRefinement(req, cfg).action, 'quantum');
});
test('exact population variance thresholds distinguish underflow and exact positive differences', () => {
  const r = decideHybridRefinement(
    { ...req, loads: [0, Number.MIN_VALUE] },
    { ...cfg, minVariance: 0 },
  );
  assert.equal(r.variance, 0);
  assert.equal(r.exactVariance.numerator, '1');
  assert.equal(r.exactVariance.denominator, '4');
  assert.equal(r.refine, true);
  assert.equal(decideHybridRefinement({ ...req, loads: [0, Number.MIN_VALUE] }, cfg).refine, false);
  assert.equal(decideHybridRefinement({ ...req, loads: [0, 2] }, cfg).variance, 1);
  assert.equal(decideHybridRefinement({ ...req, loads: [0, 2] }, cfg).refine, true);
});
test('exact moment identity agrees with independent pairwise differences on 80 integer populations', () => {
  let seed = 819;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let i = 0; i < 80; i++) {
    const loads = Array.from({ length: 1 + draw(12) }, () => draw(100));
    const r = decideHybridRefinement({ ...req, loads }, cfg);
    let num = 0n;
    for (let x = 0; x < loads.length; x++)
      for (let y = 0; y < x; y++) num += BigInt(loads[x]! - loads[y]!) ** 2n;
    const exact = BigInt(r.exactVariance.numerator);
    assert.equal(exact, num << 2148n);
    assert.equal(BigInt(r.exactVariance.denominator), BigInt(loads.length) ** 2n);
  }
});
test('shared exact binary64 helper round trips subnormals/extreme and refuses nonfinite inputs', () => {
  for (const x of [
    0,
    Number.MIN_VALUE,
    -Number.MIN_VALUE,
    1,
    2 ** -1022,
    Number.MAX_VALUE,
    -Number.MAX_VALUE,
  ])
    assert.equal(roundExactBinary64Units(exactBinary64Units(x), 1n), x);
  assert.equal(roundExactBinary64Units(1n, 2n), 0);
  assert.equal(roundExactBinary64Units(3n, 2n), 2 * Number.MIN_VALUE);
  assert.equal(roundExactBinary64Units(exactBinary64Units(Number.MAX_VALUE) * 2n, 1n), null);
  assert.throws(() => exactBinary64Units(Infinity), /finite/);
  assert.throws(() => exactBinary64Units(NaN), /finite/);
  assert.throws(() => roundExactBinary64Units(0n, 0n), /positive/);
});
