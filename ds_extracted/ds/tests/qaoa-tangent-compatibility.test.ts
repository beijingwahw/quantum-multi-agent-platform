import test from 'node:test';
import assert from 'node:assert/strict';
import { auditQaoaTangentCompatibility as audit } from '../src/research/qaoa-tangent-compatibility.js';
const geometry = { fields: [1], couplings: [], angles: [Math.PI / 4, 0.3], maxWork: 10000 };
const req = { geometry, absoluteTolerance: 1e-12, relativeTolerance: 1e-10 };
test('single-qubit QAOA analytic projected tangent Gram separates diagonal QFIM and imaginary incompatibility', () => {
  const r = audit(req);
  assert.ok(Math.abs(r.geometry.metric[0]![0]! - 4) < 1e-12);
  assert.ok(Math.abs(r.geometry.metric[1]![1]! - 4) < 1e-12);
  assert.ok(Math.abs(r.geometry.metric[1]![0]!) < 1e-12);
  assert.ok(Math.abs(r.geometry.weakCommutativity[0]![1]! - 4) < 1e-12);
  assert.ok(Math.abs(r.geometry.weakCommutativity[1]![0]! + 4) < 1e-12);
  assert.equal(r.weakCommutativityWithinTolerance, false);
  assert.equal(r.statisticalCrossCorrelationWithinTolerance, true);
  assert.equal(r.allParameterVariancesNonzeroWithinTolerance, true);
  assert.ok(Math.abs(r.maxNormalizedImaginaryCorrelation! - 1) < 1e-12);
});
test('zero imaginary block at a singular probe does not imply all parameter variances are nonzero', () => {
  const r = audit({ ...req, geometry: { ...geometry, angles: [0, 0.3] } });
  assert.equal(r.weakCommutativityWithinTolerance, true);
  assert.equal(r.allParameterVariancesNonzeroWithinTolerance, false);
  assert.equal(r.maxNormalizedImaginaryCorrelation, null);
  assert.throws(() => audit({ ...req, absoluteTolerance: 0 }), /tolerance/);
});
