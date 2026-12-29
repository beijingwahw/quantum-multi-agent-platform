import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePauliMemoryUncertainty as evaluate } from '../src/research/pauli-memory-uncertainty.js';
type E = { lowerNumerator: string; upperNumerator: string; denominator: string };
const value = (e: E) => [
  Number(e.lowerNumerator) / Number(e.denominator),
  Number(e.upperNumerator) / Number(e.denominator),
];
const check = (e: E, x: number) => {
  const [lo, hi] = value(e);
  assert.ok(lo! <= x + 1e-13 && hi! >= x - 1e-13);
};
const h = (p: number) => (p === 0 || p === 1 ? 0 : -p * Math.log2(p) - (1 - p) * Math.log2(1 - p));
test('pure product state improves the three-pair bound 1.5 to 2', () => {
  const r = evaluate({
    contextId: 'product',
    kind: 'pure-bipartite-qubit',
    blochNumerators: [0, 0, 1],
    denominator: 1,
  });
  check(r.pairwiseBound, 1.5);
  check(r.strengthenedBound, 2);
  check(r.totalConditionalUncertainty, 2);
  check(r.boundImprovement, 0.5);
  const b = evaluate({
    contextId: 'Bell',
    kind: 'pure-bipartite-qubit',
    blochNumerators: [0, 0, 0],
    denominator: 1,
  });
  check(b.totalConditionalUncertainty, 0);
  check(b.strengthenedBound, 0);
});
test('40 exact Bell diagonal and pure Bloch families match independent binary entropy calculations', () => {
  for (let i = 0; i < 40; i++) {
    const a = i % 7,
      b = (i * 3) % 7,
      c = (i * 5) % 7,
      d = 7,
      D = a + b + c + d;
    const r = evaluate({
      contextId: String(i),
      kind: 'bell-diagonal',
      bellNumerators: [a, b, c, d],
      denominator: D,
    });
    const H = [a - b + c - d, -a + b + c - d, a + b - c - d].map((x) =>
      h((1 + Math.abs(x) / D) / 2),
    );
    check(
      r.totalConditionalUncertainty,
      H.reduce((s, v) => s + v, 0),
    );
    const x = (i % 5) - 2,
      y = ((i * 3) % 5) - 2,
      z = ((i * 7) % 5) - 2;
    const p = evaluate({
      contextId: String(i),
      kind: 'pure-bipartite-qubit',
      blochNumerators: [x, y, z],
      denominator: 4,
    });
    const S = h((1 + Math.sqrt(x * x + y * y + z * z) / 4) / 2);
    check(p.entropyA, S);
    check(
      p.totalConditionalUncertainty,
      [x, y, z].reduce((s, v) => s + h((1 + v / 4) / 2), 0) - 3 * S,
    );
  }
});
test('distributed generalized GHZ has two uncertain axes and one perfect memory', () => {
  const r = evaluate({
    contextId: 'ghz',
    kind: 'generalized-ghz-distributed',
    earlyNumerator: 1,
    denominator: 5,
  });
  check(r.totalConditionalUncertainty, 2);
  check(r.strengthenedBound, 2);
  check(r.pairwiseBound, 1.5);
  assert.throws(
    () =>
      evaluate({
        contextId: 'bad',
        kind: 'pure-bipartite-qubit',
        blochNumerators: [1, 1, 1],
        denominator: 1,
      }),
    /Bloch ball/,
  );
});
