import assert from 'node:assert/strict';
import { test } from 'node:test';
import { produceCssLowerBoundProof } from '../src/research/css-proof-producer.js';
import { verifyCssLowerBoundProof } from '../src/research/css-proof-checker.js';
test('one-third odd-check packing is exact and stronger than half packing on overlapping triple supports', () => {
  const m = {
    qubits: 5,
    checks: ['10111', '11011', '11101', '11110'],
    stabilizers: [],
    weightCutoff: 2,
  };
  const half = produceCssLowerBoundProof(m, 1000, { halfPacking: true });
  const third = produceCssLowerBoundProof(m, 1000, {
    halfPacking: true,
    maximumUniformPackingDenominator: 3,
  });
  assert.equal(half.status, 'proved');
  assert.equal(third.status, 'proved');
  if (half.status !== 'proved' || third.status !== 'proved') return;
  assert.ok(third.proof.records.length < half.proof.records.length);
  assert.equal(verifyCssLowerBoundProof(m, third.proof).lowerBound, 3);
  const at = third.proof.records.findIndex((x) => x.kind === 'odd-uniform-packing');
  assert.ok(at >= 0);
  const invalid = [...third.proof.records];
  invalid[at] = { kind: 'odd-uniform-packing', denominator: 3, checks: [0, 1, 2] };
  assert.throws(
    () => verifyCssLowerBoundProof(m, { ...third.proof, records: invalid }),
    /cannot close/,
  );
  invalid[at] = { kind: 'odd-uniform-packing', denominator: 2, checks: [0, 1, 2, 3] };
  assert.throws(
    () => verifyCssLowerBoundProof(m, { ...third.proof, records: invalid }),
    /Invalid uniform/,
  );
  assert.equal(
    produceCssLowerBoundProof({ ...m, weightCutoff: 5 }, 1000, {
      maximumUniformPackingDenominator: 8,
    }).status,
    'witness',
  );
});
