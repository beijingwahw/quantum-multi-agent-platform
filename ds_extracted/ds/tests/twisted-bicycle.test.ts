import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildTwistedBicycleCode } from '../src/research/twisted-bicycle.js';
const p = (x: number, y: number) => ({ x, y });
test('reproduce rank of the two twisted constituent bicycle codes in Appendix C.2', () => {
  const a = buildTwistedBicycleCode({
    periodA: p(8, -3),
    periodB: p(3, 8),
    f: [p(0, 0), p(1, 0), p(3, 0), p(-2, 3), p(-2, -1), p(1, 2), p(2, -3)],
    g: [p(0, 0), p(0, 1), p(1, 0), p(4, 0), p(3, 3), p(5, 2), p(-4, -3)],
  });
  assert.equal(a.cellCount, 73);
  assert.equal(a.n, 146);
  assert.equal(a.logicalQubits, 36);
  assert.equal(a.rankX, 55);
  assert.equal(a.rankZ, 55);
  const b = buildTwistedBicycleCode({
    periodA: p(14, -1),
    periodB: p(1, 9),
    f: [p(0, 0), p(1, 0), p(-3, -2), p(-2, -3), p(5, 1)],
    g: [p(0, 0), p(0, 1), p(1, -1), p(1, -3), p(2, 2), p(-2, -1)],
  });
  assert.equal(b.cellCount, 127);
  assert.equal(b.n, 254);
  assert.equal(b.logicalQubits, 42);
  assert.equal(b.rankX, 106);
  assert.equal(b.rankZ, 106);
});
test('period boundary cancellation and both signs of determinant are handled exactly', () => {
  const a = buildTwistedBicycleCode({
    periodA: p(2, 1),
    periodB: p(0, 2),
    f: [p(0, 0), p(2, 1)],
    g: [p(0, 0)],
  });
  assert.equal(a.cellCount, 4);
  assert.equal(a.normalizedMonomialCounts.f, 0);
  assert.equal(a.logicalQubits, 0);
  const b = buildTwistedBicycleCode({
    periodA: p(0, 2),
    periodB: p(2, 1),
    f: [p(0, 0), p(2, 1)],
    g: [p(0, 0)],
  });
  assert.equal(b.n, a.n);
  assert.equal(b.logicalQubits, a.logicalQubits);
  assert.throws(
    () => buildTwistedBicycleCode({ periodA: p(1, 2), periodB: p(2, 4), f: [], g: [] }),
    /Singular/,
  );
});
test('rectangular gross code rank and parity-check weight reproduce published parameters except distance', () => {
  const r = buildTwistedBicycleCode({
    periodA: p(12, 0),
    periodB: p(0, 6),
    f: [p(0, 0), p(1, 0), p(-1, -3)],
    g: [p(0, 0), p(0, 1), p(3, -1)],
  });
  assert.equal(r.n, 144);
  assert.equal(r.logicalQubits, 12);
  assert.equal(r.maxGeneratorWeight, 6);
});
