import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssCompleteLocalityHierarchyArtifact } from '../src/core/qpu/css-complete-locality-hierarchy-artifact.js';
import { verifyCssCompleteLocalityHierarchyArtifact } from '../src/core/qpu/css-complete-locality-hierarchy-artifact-replay.js';
const checks = ['1111000', '1100110', '1010101'],
  edges = Array.from({ length: 6 }, (_, i) => [i, i + 1] as const);
test('independent complete family replay rejects fabricated region coverage', () => {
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
      maxLevel: 3,
      maxTransitions: 1000,
      maximumExhaustiveOperations: 100000,
      maximumCertifiedHierarchyLevel: 2,
      maximumRegionMasks: 128,
    },
    p = compileCssCompleteLocalityHierarchyArtifact(r);
  assert.equal(
    verifyCssCompleteLocalityHierarchyArtifact(r, p).certificate?.decision,
    'admit-sufficient-hierarchy-bound',
  );
  assert.ok(p.certificate);
  assert.equal(
    verifyCssCompleteLocalityHierarchyArtifact(r, {
      ...p,
      certificate: { ...p.certificate, completeRegionMaskCount: 127 },
    }).status,
    'proof-mismatch',
  );
});
