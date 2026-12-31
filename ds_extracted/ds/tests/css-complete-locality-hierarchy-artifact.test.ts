import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssCompleteLocalityHierarchyArtifact } from '../src/core/qpu/css-complete-locality-hierarchy-artifact.js';
const checks = ['1111000', '1100110', '1010101'],
  edges = Array.from({ length: 6 }, (_, i) => [i, i + 1] as const);
test('complete finite Steane cleaning region census admits verified level two without supplied regions', () => {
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
  assert.equal(p.certificate?.decision, 'admit-sufficient-hierarchy-bound');
  assert.equal(p.certificate?.completeRegionMaskCount, 128);
  assert.equal(p.certificate?.sufficientLogicalHierarchyLevel, 2);
  assert.equal(
    compileCssCompleteLocalityHierarchyArtifact({ ...r, maximumRegionMasks: 127 }).status,
    'CSS-complete-locality-region-proof-withheld',
  );
});
