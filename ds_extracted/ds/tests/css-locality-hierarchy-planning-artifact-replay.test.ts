import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssLocalityHierarchyPlanningArtifact } from '../src/core/qpu/css-locality-hierarchy-planning-artifact.js';
import { verifyCssLocalityHierarchyPlanningArtifact } from '../src/core/qpu/css-locality-hierarchy-planning-artifact-replay.js';
const checks = ['1111000', '1100110', '1010101'],
  edges = Array.from({ length: 6 }, (_, i) => [i, i + 1] as const);
test('independent signed-preservation/geometry/cleaning replay rejects forged hierarchy admission', () => {
  const circuit = {
      qubits: 7,
      xChecks: checks,
      zChecks: checks,
      layers: [Array.from({ length: 7 }, (_, i) => ({ gate: 'h' as const, qubits: [i] }))],
      maximumWork: 100000,
    },
    r = {
      circuit,
      edges,
      cleanableRegions: [
        { id: 'A', qubits: [0, 1, 2] },
        { id: 'B', qubits: [3, 4, 5] },
      ],
      maxLevel: 3,
      maxTransitions: 100,
      maximumExhaustiveOperations: 100000,
      maximumCertifiedHierarchyLevel: 1,
    },
    p = compileCssLocalityHierarchyPlanningArtifact(r);
  assert.equal(
    verifyCssLocalityHierarchyPlanningArtifact(r, p).certificate?.decision,
    'withhold-hierarchy-bound-cap',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyCssLocalityHierarchyPlanningArtifact(r, {
      ...p,
      certificate: { ...p.certificate, decision: 'admit-sufficient-hierarchy-bound' },
    }).status,
    'proof-mismatch',
  );
});
