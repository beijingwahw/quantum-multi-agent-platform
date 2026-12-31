import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileCssHierarchicalLossResourceAdmission } from '../src/core/qpu/css-hierarchical-loss-resource-admission.js';
import { verifyCssHierarchicalLossResourceAdmission } from '../src/core/qpu/css-hierarchical-loss-resource-admission-replay.js';
const h = ['1111000', '1100110', '1010101'];
const checks = [...h.map((x) => x + '0000000'), ...h.map((x) => '0000000' + x)];
const geometry = {
  qubits: 14,
  xChecks: checks,
  zChecks: checks,
  locatedErasures: [],
  maximumUnknownErrors: 1,
  maximumRegions: 42,
  maximumRankWork: 100000,
};
const r = { loss: { geometry }, maximumDecompositionWork: 100000 };
test('hierarchical gate succeeds by canonical factorization after full-region budget withholds', () => {
  const p = compileCssHierarchicalLossResourceAdmission(r);
  assert.equal(p.artifact?.method, 'canonical-direct-sum-fixed-erasure');
  assert.equal(
    verifyCssHierarchicalLossResourceAdmission(r, p).status,
    'verified-css-hierarchical-loss-resource-admission-replay',
  );
  const direct = { ...r, loss: { geometry: { ...geometry, maximumRegions: 91 } } };
  const q = compileCssHierarchicalLossResourceAdmission(direct);
  assert.equal(q.artifact?.method, 'exact-fixed-erasure-region-census');
  assert.equal(
    verifyCssHierarchicalLossResourceAdmission(direct, q).status,
    'verified-css-hierarchical-loss-resource-admission-replay',
  );
  assert.equal(
    compileCssHierarchicalLossResourceAdmission({ ...r, maximumDecompositionWork: 1 }).status,
    'css-hierarchical-loss-resource-withheld',
  );
});
