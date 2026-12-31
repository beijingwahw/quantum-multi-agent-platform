import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyJobShopMakespanProofArtifact } from '../src/research/job-shop-makespan-proof-artifact.js';
import { verifyJobShopMakespanProofArtifact } from '../src/research/job-shop-makespan-proof-artifact-replay.js';
test('verified incumbent and exact immediately smaller horizon certify job shop optimal makespan', () => {
  const operations = [
    { id: 'a', resource: 'm0', duration: 2, after: [] },
    { id: 'b', resource: 'm1', duration: 3, after: ['a'] },
    { id: 'c', resource: 'm0', duration: 2, after: [] },
    { id: 'd', resource: 'm1', duration: 3, after: ['c'] },
  ];
  const r = {
    operations,
    proposedStarts: [
      { id: 'a', start: 0 },
      { id: 'b', start: 2 },
      { id: 'c', start: 2 },
      { id: 'd', start: 5 },
    ],
    maximumPropagationWork: 10000,
    maximumPropagationReplayWork: 10000,
    maximumProofNodes: 100,
    maximumProofWork: 10000,
  };
  const p = certifyJobShopMakespanProofArtifact(r);
  assert.equal(p.status, 'certified-optimal-job-shop-makespan-artifact');
  assert.equal(
    verifyJobShopMakespanProofArtifact(r, p).status,
    'verified-optimal-job-shop-makespan-artifact',
  );
  if (p.status !== 'certified-optimal-job-shop-makespan-artifact')
    throw new Error('expected optimal');
  assert.equal(p.certificate.makespan, 8);
  assert.equal(
    verifyJobShopMakespanProofArtifact(r, { ...p, certificate: { ...p.certificate, makespan: 7 } })
      .status,
    'proof-mismatch',
  );
});
