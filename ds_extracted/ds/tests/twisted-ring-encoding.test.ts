import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileTwistedRingFirstHarmonic,
  decodeTwistedRing,
  twistedRingCodeword,
  twistedRingReadout,
  twistedRingUnsatisfiedBonds,
} from '../src/research/twisted-ring-encoding.js';
test('frustrated ring ground manifold is exactly the 2n-cycle and linear readout recovers phases', () => {
  for (let n = 3; n <= 9; n++) {
    const words = Array.from({ length: 2 * n }, (_, v) => twistedRingCodeword(n, v));
    let valid = 0;
    for (let state = 0; state < 2 ** n; state++) {
      const bits = Array.from({ length: n }, (_, i) => (state >>> i) & 1);
      const walls = twistedRingUnsatisfiedBonds(bits);
      assert.equal(walls % 2, 1);
      const v = decodeTwistedRing(bits);
      if (v === null) {
        assert.ok(walls >= 3);
        continue;
      }
      valid++;
      assert.equal(walls, 1);
      assert.deepEqual(bits, words[v]);
      const neighbors = bits.flatMap((_, i) => {
        const flip = bits.map((b, j) => (j === i ? 1 - b : b));
        const w = decodeTwistedRing(flip);
        return w === null ? [] : [w];
      });
      assert.deepEqual(
        neighbors.sort((a, b) => a - b),
        [(v + 1) % (2 * n), (v + 2 * n - 1) % (2 * n)].sort((a, b) => a - b),
      );
      const z = twistedRingReadout(bits);
      assert.ok(
        Math.hypot(z.re - Math.cos((Math.PI * v) / n), z.im - Math.sin((Math.PI * v) / n)) < 2e-15,
      );
    }
    assert.equal(valid, 2 * n);
  }
});
test('first-harmonic compiler matches direct angular objective and certifies a strict stored penalty', () => {
  const n = 4,
    fields = [
      { re: 1.2, im: -0.7 },
      { re: -0.4, im: 0.6 },
    ],
    pair = { left: 0, right: 1, re: 0.8, im: -0.3 };
  const plan = compileTwistedRingFirstHarmonic(n, fields, [pair], 10);
  assert.equal(plan.strictStoredCoefficientGroundManifoldCertified, true);
  assert.equal(
    compileTwistedRingFirstHarmonic(n, fields, [pair], 0.1)
      .strictStoredCoefficientGroundManifoldCertified,
    false,
  );
  const energy = (bits: readonly number[], withRing = false) => {
    const z = bits.map((b) => 1 - 2 * b);
    return (
      plan.linear.reduce((acc, h, i) => acc + h * z[i]!, 0) +
      [...plan.quadratic, ...(withRing ? plan.ring : [])].reduce(
        (acc, t) => acc + t.coefficient * z[t.left]! * z[t.right]!,
        0,
      )
    );
  };
  for (let a = 0; a < 2 * n; a++)
    for (let b = 0; b < 2 * n; b++) {
      const x = (Math.PI * a) / n,
        y = (Math.PI * b) / n;
      const expected =
        2 *
        (fields[0]!.re * Math.cos(x) +
          fields[0]!.im * Math.sin(x) +
          fields[1]!.re * Math.cos(y) +
          fields[1]!.im * Math.sin(y) +
          pair.re * Math.cos(y - x) -
          pair.im * Math.sin(y - x));
      assert.ok(
        Math.abs(energy([...twistedRingCodeword(n, a), ...twistedRingCodeword(n, b)]) - expected) <
          5e-15,
      );
    }
  let valid = Infinity,
    invalid = Infinity;
  for (let state = 0; state < 256; state++) {
    const bits = Array.from({ length: 8 }, (_, i) => (state >>> i) & 1),
      e = energy(bits, true);
    if (decodeTwistedRing(bits.slice(0, 4)) !== null && decodeTwistedRing(bits.slice(4)) !== null)
      valid = Math.min(valid, e);
    else invalid = Math.min(invalid, e);
  }
  assert.ok(valid < invalid);
  assert.throws(() => compileTwistedRingFirstHarmonic(n, fields, [pair, pair], 10), /Duplicate/);
  assert.throws(
    () => compileTwistedRingFirstHarmonic(n, fields, [{ ...pair, right: 0 }], 10),
    /indices/,
  );
  assert.throws(() => twistedRingCodeword(2, 0), /qubits/);
  assert.throws(() => decodeTwistedRing([0, 1, 2]), /bit/);
});
