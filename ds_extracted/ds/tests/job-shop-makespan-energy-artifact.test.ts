import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyJobShopMakespanProofArtifact } from '../src/research/job-shop-makespan-proof-artifact.js';
import { verifyJobShopMakespanProofArtifact } from '../src/research/job-shop-makespan-proof-artifact-replay.js';
const ops = [
  { id: 'P', resource: 'p', duration: 1 },
  ...['A', 'B', 'C'].map((id) => ({ id, resource: 'shared', duration: 2, after: ['P'] })),
  { id: 'Q', resource: 'q', duration: 1, after: ['A', 'B', 'C'] },
];
const r = {
  operations: ops,
  proposedStarts: [
    { id: 'P', start: 0 },
    { id: 'A', start: 1 },
    { id: 'B', start: 3 },
    { id: 'C', start: 5 },
    { id: 'Q', start: 7 },
  ],
  maximumPropagationWork: 0,
  maximumPropagationReplayWork: 10000,
  maximumProofNodes: 1,
  maximumProofWork: 10000,
  maximumProofEnergyChecks: 10000,
};
test('mandatory energy proof certifies predecessor horizon in a single-node makespan artifact', () => {
  const p = certifyJobShopMakespanProofArtifact(r);
  assert.equal(p.status, 'certified-optimal-job-shop-makespan-artifact');
  assert.equal(
    verifyJobShopMakespanProofArtifact(r, p).status,
    'verified-optimal-job-shop-makespan-artifact',
  );
  if (p.status !== 'certified-optimal-job-shop-makespan-artifact') return;
  const proof = p.certificate.disjunctiveProof;
  assert.equal(proof?.status, 'certified-infeasible-job-shop-disjunctive-tree');
  if (proof?.status === 'certified-infeasible-job-shop-disjunctive-tree') {
    assert.equal(proof.certificate.nodes[0]?.kind, 'mandatory-window-overload');
  }
  assert.equal(
    certifyJobShopMakespanProofArtifact({ ...r, maximumProofEnergyChecks: 0 }).status,
    'job-shop-makespan-disjunctive-proof-withheld',
  );
  assert.equal(
    verifyJobShopMakespanProofArtifact({ ...r, maximumProofEnergyChecks: 0 }, p).status,
    'proof-mismatch',
  );
});
