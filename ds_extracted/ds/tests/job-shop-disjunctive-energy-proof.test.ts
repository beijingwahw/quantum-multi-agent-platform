import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyJobShopDisjunctiveProof } from '../src/research/job-shop-disjunctive-proof.js';
import { verifyJobShopDisjunctiveProof } from '../src/research/job-shop-disjunctive-proof-replay.js';
test('optional branch-local energy cut certifies mandatory overload with one node', () => {
  const operations = [
    { id: 'P', resource: 'x', duration: 1 },
    ...['A', 'B', 'C'].map((id) => ({ id, resource: 'm', duration: 2, after: ['P'] })),
    { id: 'Q', resource: 'x', duration: 1, after: ['A', 'B', 'C'] },
  ];
  const r = {
    operations,
    horizon: 6,
    maximumNodes: 1,
    maximumWork: 10000,
    maximumEnergyChecks: 100,
  };
  const p = certifyJobShopDisjunctiveProof(r);
  assert.equal(p.status, 'certified-infeasible-job-shop-disjunctive-tree');
  if (p.status !== 'certified-infeasible-job-shop-disjunctive-tree')
    throw new Error('expected energy proof');
  assert.equal(p.certificate.nodes[0]?.kind, 'mandatory-window-overload');
  assert.equal(
    verifyJobShopDisjunctiveProof(r, p).status,
    'verified-infeasible-job-shop-disjunctive-tree',
  );
  const node = p.certificate.nodes[0];
  if (node?.kind !== 'mandatory-window-overload') throw new Error('expected overload');
  assert.equal(
    verifyJobShopDisjunctiveProof(r, {
      ...p,
      certificate: {
        ...p.certificate,
        nodes: [{ ...node, mandatoryUnits: node.mandatoryUnits + 1 }],
      },
    }).status,
    'proof-mismatch',
  );
  assert.equal(
    certifyJobShopDisjunctiveProof({ ...r, maximumEnergyChecks: 0 }).status,
    'job-shop-disjunctive-proof-node-cap-withheld',
  );
});
