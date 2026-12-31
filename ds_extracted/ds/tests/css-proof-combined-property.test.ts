import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { verifyCssLowerBoundProof } from '../src/research/css-proof-checker.js';
test('seeded combined minimum-support, half/uniform-packing and derived-check CSS sector lower-bound proofs and witnesses match independent exhaustive support enumeration', () => {
  let state = 328;
  const draw = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 16) % n;
  };
  const wt = (m: number) => m.toString(2).split('1').length - 1;
  const parity = (m: number) => wt(m) % 2;
  const row = (m: number) => Array.from({ length: 6 }, (_, i) => String((m >>> i) & 1)).join('');
  for (let trial = 0; trial < 128; trial++) {
    const G = [draw(64), draw(64)];
    const allowed = Array.from({ length: 64 }, (_, i) => i).filter((v) =>
      G.every((g) => parity(g & v) === 0),
    );
    const H = [allowed[draw(allowed.length)]!, allowed[draw(allowed.length)]!];
    const span = new Set([0, G[0]!, G[1]!, G[0]! ^ G[1]!]);
    const W = 1 + draw(4);
    const expected = Array.from({ length: 64 }, (_, v) => v).some(
      (v) => wt(v) <= W && !span.has(v) && H.every((h) => parity(h & v) === 0),
    );
    const model = { qubits: 6, checks: H.map(row), stabilizers: G.map(row), weightCutoff: W };
    const r = produceCssLowerBoundProof(model, 10000, {
      minimumSupportClosure: true,
      halfPacking: true,
      maximumDerivedCheckPairs: 8,
      maximumUniformPackingDenominator: 4,
    });
    assert.equal(r.status, expected ? 'witness' : 'proved');
    if (r.status === 'proved')
      assert.equal(verifyCssLowerBoundProof(model, r.proof).lowerBound, W + 1);
  }
});
