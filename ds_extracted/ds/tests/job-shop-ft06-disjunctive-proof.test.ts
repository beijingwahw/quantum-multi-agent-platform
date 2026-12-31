import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateJobShopSchedule, type JobShopOperation } from '../src/core/job-shop-windows.js';
import { certifyJobShopDisjunctiveProof } from '../src/research/job-shop-disjunctive-proof.js';
import { verifyJobShopDisjunctiveProof } from '../src/research/job-shop-disjunctive-proof-replay.js';
import { certifyJobShopMakespanProofArtifact } from '../src/research/job-shop-makespan-proof-artifact.js';
import { verifyJobShopMakespanProofArtifact } from '../src/research/job-shop-makespan-proof-artifact-replay.js';
const ft06 = [
  [2, 1, 0, 3, 1, 6, 3, 7, 5, 3, 4, 6],
  [1, 8, 2, 5, 4, 10, 5, 10, 0, 10, 3, 4],
  [2, 5, 3, 4, 5, 8, 0, 9, 1, 1, 4, 7],
  [1, 5, 0, 5, 2, 5, 3, 3, 4, 8, 5, 9],
  [2, 9, 1, 3, 4, 5, 5, 4, 0, 3, 3, 1],
  [1, 3, 3, 3, 5, 9, 0, 10, 4, 4, 2, 1],
];
const operations: JobShopOperation[] = ft06.flatMap((row, job) =>
  Array.from({ length: 6 }, (_, i) => ({
    id: `${job}:${i}`,
    resource: String(row[2 * i]),
    duration: row[2 * i + 1]!,
    after: i === 0 ? [] : [`${job}:${i - 1}`],
  })),
);

test('public ft06 55 incumbent and explicit independent H54 branch tree certificate', () => {
  const starts = [
    [6, 9, 16, 33, 40, 49],
    [0, 8, 15, 26, 40, 50],
    [0, 5, 9, 21, 30, 38],
    [11, 16, 22, 27, 30, 44],
    [13, 22, 25, 36, 50, 54],
    [8, 11, 17, 30, 45, 54],
  ];
  const proposedStarts = starts.flatMap((row, j) =>
    row.map((start, i) => ({ id: j + ':' + i, start })),
  );
  assert.equal(
    validateJobShopSchedule(operations, new Map(proposedStarts.map((x) => [x.id, x.start])), 55),
    55,
  );
  const r = { operations, horizon: 54, maximumNodes: 5000, maximumWork: 10000000 };
  const p = certifyJobShopDisjunctiveProof(r);
  assert.equal(p.status, 'certified-infeasible-job-shop-disjunctive-tree');
  assert.equal(
    verifyJobShopDisjunctiveProof(r, p).status,
    'verified-infeasible-job-shop-disjunctive-tree',
  );
  const a = {
    operations,
    proposedStarts,
    maximumPropagationWork: 10000000,
    maximumPropagationReplayWork: 2000000,
    maximumProofNodes: 5000,
    maximumProofWork: 10000000,
  };
  const proof = certifyJobShopMakespanProofArtifact(a);
  assert.equal(proof.status, 'certified-optimal-job-shop-makespan-artifact');
  assert.equal(
    verifyJobShopMakespanProofArtifact(a, proof).status,
    'verified-optimal-job-shop-makespan-artifact',
  );
});
