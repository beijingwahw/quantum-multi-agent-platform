import { test } from 'node:test';
import assert from 'node:assert/strict';
import { traceBalancedOracleComposition } from '../src/research/random-oracle-code-gate.js';
test('exact minimum balanced gate n and recursive bias orbit agree with independent integer calculation', () => {
  const r = traceBalancedOracleComposition({
    code: ['0011', '1100'],
    depth: 3,
    maxRationalBits: 65536,
  });
  assert.equal(r.blocks, 6);
  assert.equal(r.balancedBiasPremise, true);
  assert.equal(r.complete, true);
  assert.equal(r.allComputedLevelsWithinBias, true);
  let a = 1n,
    b = 2n;
  for (let i = 1; i <= 3; i++) {
    const yes = 2n * a * a * (b - a) * (b - a),
      total = b ** 4n;
    a = total ** 6n - (total - yes) ** 6n;
    b = total ** 6n;
    const got = r.rows[i]!.output;
    assert.equal(BigInt(got.numerator) * b, a * BigInt(got.denominator));
  }
});
test('large gate denominator budget is reported as uncomputed rather than rounded orbit', () => {
  const r = traceBalancedOracleComposition({
    code: ['0000000011111111'],
    depth: 2,
    maxRationalBits: 256,
  });
  assert.equal(r.complete, false);
  assert.equal(r.rows.length, 1);
  assert.ok(r.blocks > 45000);
  assert.throws(
    () => traceBalancedOracleComposition({ code: ['01'], depth: 100, maxRationalBits: 256 }),
    /budget/,
  );
});
