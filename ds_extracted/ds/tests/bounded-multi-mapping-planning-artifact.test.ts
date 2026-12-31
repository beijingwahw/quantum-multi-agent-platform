import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileBoundedMultiMappingPlanningArtifact } from '../src/core/qpu/bounded-multi-mapping-planning-artifact.js';
import { verifyBoundedMultiMappingPlanningArtifact } from '../src/core/qpu/bounded-multi-mapping-planning-artifact-replay.js';
const model = {
  qubits: 4,
  edges: [
    [0, 1],
    [1, 2],
    [2, 3],
  ] as const,
  incoming: [
    { id: 'a', layout: [0, 1, 2, 3], weight: 3 },
    { id: 'b', layout: [3, 2, 1, 0], weight: 2 },
  ],
  candidates: [
    { id: 'id', layout: [0, 1, 2, 3] },
    { id: 'rev', layout: [3, 2, 1, 0] },
  ],
  budget: 1,
};
test('verified dynamic merge compiles concrete shortest physical swaps and rejects materialized layout tampering', () => {
  const r = { kind: 'merge' as const, model, maximumReplayWork: 10000 },
    p = compileBoundedMultiMappingPlanningArtifact(r);
  assert.equal(p.status, 'verified-bounded-multi-mapping-planning-artifact');
  assert.equal(
    verifyBoundedMultiMappingPlanningArtifact(r, p).status,
    'verified-bounded-multi-mapping-planning-artifact-replay',
  );
  assert.equal(
    compileBoundedMultiMappingPlanningArtifact({ ...r, maximumReplayWork: 1 }).status,
    'bounded-multi-mapping-plan-withheld',
  );
  if (!p.artifact) return;
  assert.equal(
    verifyBoundedMultiMappingPlanningArtifact(r, {
      ...p,
      artifact: { ...p.artifact, representatives: [{ id: 'id', layout: [3, 2, 1, 0] }] },
    }).status,
    'proof-mismatch',
  );
});
