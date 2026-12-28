import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certifyHgpDaviesGap } from '../src/research/hgp-davies-gap.js';
const r = {
  factorA: { bits: 2, checks: ['11'] },
  factorB: { bits: 2, checks: ['11'] },
  odds: { numerator: 11, denominator: 10 },
  maxStatesPerFactor: 1024,
};
const val = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
test('full-row-rank HGP dimensions and exact factor gap certificates', () => {
  const a = certifyHgpDaviesGap(r);
  assert.equal(a.physicalQubits, 5);
  assert.equal(a.logicalQubits, 1);
  assert.equal(a.ell, 4);
  assert.equal(a.w, 4);
  assert.equal(a.factorA.verifiedDetailedBalanceTreeEdges, 3);
  assert.deepEqual(a.factorA.treeGapLower, a.factorB.treeGapLower);
  assert.ok(val(a.quantumGapLower) > 0);
  assert.ok(val(a.quantumGapLower) <= val(a.chargedSectorLower));
});
test('rank deficiency and incomplete exact factor budget cannot certify HGP theorem', () => {
  assert.throws(
    () => certifyHgpDaviesGap({ ...r, factorA: { bits: 2, checks: ['11', '11'] } }),
    /full row rank/,
  );
  assert.throws(
    () => certifyHgpDaviesGap({ ...r, maxStatesPerFactor: 3 }),
    /bounded finite reference/,
  );
});
