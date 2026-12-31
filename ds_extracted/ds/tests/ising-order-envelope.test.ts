import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyIsingPairOrdering } from '../src/core/qpu/ising-order-envelope.js';
import { exactBinary64Units as u } from '../src/utils/exact-binary64.js';

const contextDigest = 'a'.repeat(64);
test('shared coefficient uncertainty cancels unchanged features instead of double charging both energies', () => {
  const report = certifyIsingPairOrdering({
    contextDigest,
    linear: [
      { nominal: 0, min: -0.2, max: 0.2 },
      { nominal: 0.12, min: 0.09, max: 0.15 },
    ],
    quadratic: [],
    preferred: [-1, -1],
    alternative: [-1, 1],
  });
  assert.equal(report.status, 'strictly-preferred');
  assert.equal(report.nominalGap, 0.24);
  assert.equal(report.lowerGap, 0.18);
  assert.equal(report.upperGap, 0.3);
  assert.equal(report.uniformPairError, 0.46);
  assert.equal(report.changedTerms, 1);
  const reversed = certifyIsingPairOrdering({
    contextDigest,
    linear: [
      { nominal: 0, min: -0.2, max: 0.2 },
      { nominal: 0.12, min: 0.09, max: 0.15 },
    ],
    quadratic: [],
    preferred: [-1, 1],
    alternative: [-1, -1],
  });
  assert.equal(reversed.status, 'strictly-alternative');
  assert.equal(reversed.envelopeDigest, report.envelopeDigest);
});
test('all uncertainty-box vertices independently reproduce exact pair gap extrema', () => {
  let seed = 29;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 24;
  for (let t = 0; t < 48; t++) {
    const coeff = () => {
      const nominal = ((rand() % 17) - 8) / 8;
      return { nominal, min: nominal - (rand() % 4) / 16, max: nominal + (rand() % 4) / 16 };
    };
    const linear = Array.from({ length: 3 }, coeff);
    const quadratic = [
      { left: 0, right: 1, ...coeff() },
      { left: 1, right: 2, ...coeff() },
      { left: 0, right: 2, ...coeff() },
    ];
    const spin = () => Array.from({ length: 3 }, () => (rand() % 2 === 0 ? 1 : -1));
    const a = spin(),
      b = spin();
    const report = certifyIsingPairOrdering({
      contextDigest,
      linear,
      quadratic,
      preferred: a,
      alternative: b,
    });
    const values = [...linear, ...quadratic];
    let min: bigint | undefined, max: bigint | undefined;
    for (let vertex = 0; vertex < 1 << values.length; vertex++) {
      const v = values.map((c, i) => u((vertex & (1 << i)) === 0 ? c.min : c.max));
      const energy = (s: number[]) =>
        v.slice(0, 3).reduce((sum, x, i) => sum + x * BigInt(s[i]!), 0n) +
        quadratic.reduce((sum, e, i) => sum + v[3 + i]! * BigInt(s[e.left]! * s[e.right]!), 0n);
      const gap = energy(b) - energy(a);
      if (min === undefined || gap < min) min = gap;
      if (max === undefined || gap > max) max = gap;
    }
    assert.equal(report.lowerGapUnits, min!.toString());
    assert.equal(report.upperGapUnits, max!.toString());
  }
});
test('strict zero boundary, exact subnormal margin, and malformed models fail closed', () => {
  const r = {
    contextDigest,
    linear: [{ nominal: 0, min: 0, max: 1 }],
    quadratic: [],
    preferred: [-1],
    alternative: [1],
  };
  assert.equal(certifyIsingPairOrdering(r).status, 'ordering-not-certified');
  const tiny = {
    ...r,
    linear: [{ nominal: Number.MIN_VALUE, min: Number.MIN_VALUE, max: Number.MIN_VALUE }],
  };
  assert.equal(certifyIsingPairOrdering(tiny).lowerGapUnits, '2');
  assert.equal(certifyIsingPairOrdering(tiny).status, 'strictly-preferred');
  assert.equal(certifyIsingPairOrdering({ ...r, alternative: [-1] }).status, 'identical-energy');
  assert.throws(
    () => certifyIsingPairOrdering({ ...r, linear: [{ nominal: 1, min: 2, max: 3 }] }),
    /interval/,
  );
  assert.throws(() => certifyIsingPairOrdering({ ...r, preferred: [0] }), /spin/);
  const e = { left: 0, right: 1, nominal: 0, min: -1, max: 1 };
  assert.throws(
    () =>
      certifyIsingPairOrdering({
        ...r,
        linear: [r.linear[0]!, r.linear[0]!],
        preferred: [1, 1],
        alternative: [-1, -1],
        quadratic: [e, { ...e, left: 1, right: 0 }],
      }),
    /Duplicate/,
  );
});
