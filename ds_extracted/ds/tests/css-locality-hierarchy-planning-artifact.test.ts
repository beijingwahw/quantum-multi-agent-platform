import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssLocalityHierarchyPlanningArtifact } from '../src/core/qpu/css-locality-hierarchy-planning-artifact.js';
const checks = ['1111000', '1100110', '1010101'],
  edges = Array.from({ length: 6 }, (_, i) => [i, i + 1] as const);
test('verified Steane transversal H admits level-two sufficient bound; sign-flipping circuit rejects', () => {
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
      maximumCertifiedHierarchyLevel: 2,
    };
  const p = compileCssLocalityHierarchyPlanningArtifact(r);
  assert.equal(p.certificate?.decision, 'admit-sufficient-hierarchy-bound');
  assert.equal(p.certificate?.sufficientLogicalHierarchyLevel, 2);
  assert.equal(
    compileCssLocalityHierarchyPlanningArtifact({ ...r, maximumCertifiedHierarchyLevel: 1 })
      .certificate?.decision,
    'withhold-hierarchy-bound-cap',
  );
  assert.equal(
    compileCssLocalityHierarchyPlanningArtifact({
      ...r,
      circuit: { ...circuit, layers: [[{ gate: 'z', qubits: [0] }]] },
    }).certificate?.decision,
    'reject-code-preservation',
  );
});
