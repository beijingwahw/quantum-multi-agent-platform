import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyAbstractCssSyndromeOrderEquivalence,
  type AbstractCssSyndromeOrderEquivalenceRequest,
} from '../src/research/abstract-css-syndrome-order-equivalence.js';
import { verifyAbstractCssSyndromeOrderEquivalence } from '../src/research/abstract-css-syndrome-order-equivalence-replay.js';
const g = (checkId: string, dataId: string) => ({ id: checkId + dataId, checkId, dataId });
const r: AbstractCssSyndromeOrderEquivalenceRequest = {
  dataIds: ['a', 'b'],
  checks: [
    { id: 'x', basis: 'X', dataIds: ['a', 'b'] },
    { id: 'z', basis: 'Z', dataIds: ['a', 'b'] },
  ],
  gateOrder: [g('x', 'a'), g('x', 'b'), g('z', 'a'), g('z', 'b')],
  maximumWork: 10000,
};
test('canonical ideal CSS CNOT permutation equivalent under even crossing and independently derived block map', () => {
  const p = certifyAbstractCssSyndromeOrderEquivalence(r);
  assert.equal(p.certificate?.idealAbstractCnotPermutationEquivalent, true);
  assert.equal(p.certificate?.crossing[0]!.xBeforeZCount, 2);
  assert.equal(
    verifyAbstractCssSyndromeOrderEquivalence(r, p, 10000).status,
    'verified-abstract-CSS-syndrome-order-equivalence',
  );
  const mixed = { ...r, gateOrder: [g('x', 'a'), g('z', 'b'), g('x', 'b'), g('z', 'a')] },
    q = certifyAbstractCssSyndromeOrderEquivalence(mixed);
  assert.equal(q.certificate?.cssChecksCommute, true);
  assert.equal(q.certificate?.idealAbstractCnotPermutationEquivalent, false);
  assert.equal(q.certificate?.crossing[0]!.unwantedAncillaCouplingParity, 1);
  assert.equal(
    verifyAbstractCssSyndromeOrderEquivalence(mixed, q, 10000).status,
    'verified-abstract-CSS-syndrome-order-equivalence',
  );
  assert.ok(q.certificate);
  const bad = structuredClone(q);
  bad.certificate.columns[2]!.actualOutput = '0000';
  assert.equal(
    verifyAbstractCssSyndromeOrderEquivalence(mixed, bad, 10000).status,
    'proof-mismatch',
  );
});
