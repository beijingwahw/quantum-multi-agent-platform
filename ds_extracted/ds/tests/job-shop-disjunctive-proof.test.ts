import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyJobShopDisjunctiveProof } from '../src/research/job-shop-disjunctive-proof.js';
import { verifyJobShopDisjunctiveProof } from '../src/research/job-shop-disjunctive-proof-replay.js';
test('explicit disjunctive tree proves infeasible horizon and independently validates feasible schedule', () => {
  const ops = [
    { id: 'a', resource: 'm0', duration: 2, after: [] },
    { id: 'b', resource: 'm1', duration: 3, after: ['a'] },
    { id: 'c', resource: 'm0', duration: 2, after: [] },
    { id: 'd', resource: 'm1', duration: 3, after: ['c'] },
  ];
  const r = { operations: ops, horizon: 6, maximumNodes: 100, maximumWork: 10000 };
  const p = certifyJobShopDisjunctiveProof(r);
  assert.equal(p.status, 'certified-infeasible-job-shop-disjunctive-tree');
  assert.equal(
    verifyJobShopDisjunctiveProof(r, p).status,
    'verified-infeasible-job-shop-disjunctive-tree',
  );
  if (p.status !== 'certified-infeasible-job-shop-disjunctive-tree')
    throw new Error('expected infeasible proof');
  assert.equal(
    verifyJobShopDisjunctiveProof(r, {
      ...p,
      certificate: { ...p.certificate, nodes: [{ kind: 'resource-load', resource: 'm0' }] },
    }).status,
    'proof-mismatch',
  );
  const feasible = { ...r, horizon: 8 },
    q = certifyJobShopDisjunctiveProof(feasible);
  assert.equal(
    verifyJobShopDisjunctiveProof(feasible, q).status,
    'verified-feasible-job-shop-disjunctive-schedule',
  );
  assert.equal(
    certifyJobShopDisjunctiveProof({ ...r, maximumNodes: 1 }).status,
    'job-shop-disjunctive-proof-node-cap-withheld',
  );
});
