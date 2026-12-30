import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteDependenceRobustCollapseBound } from '../src/research/finite-dependence-robust-collapse-bound.js';
import { verifyFiniteDependenceRobustCollapseBound } from '../src/research/finite-dependence-robust-collapse-replay.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('independent subset census and exact attaining correlated joint law prove instance sharpness', () => {
  const r = {
      qubitFailureUpperBounds: [f(99, 100), f(1, 100), f(1, 100)],
      collapseThreshold: 2,
      maxIntegerBits: 128,
    },
    p = certifyFiniteDependenceRobustCollapseBound(r),
    atoms = [
      { failedQubits: [0, 1], mass: f(1, 100) },
      { failedQubits: [0, 2], mass: f(1, 100) },
      { failedQubits: [0], mass: f(97, 100) },
      { failedQubits: [], mass: f(1, 100) },
    ],
    a = verifyFiniteDependenceRobustCollapseBound(r, p, 8, atoms);
  assert.equal(a.status, 'verified-finite-dependence-robust-collapse-bound');
  assert.equal(a.certificate?.sharpnessEstablishedForDeclaredInstance, true);
  assert.equal(
    verifyFiniteDependenceRobustCollapseBound(r, p, 7, atoms).status,
    'robust-collapse-replay-subset-budget-exhausted',
  );
  atoms[0]!.mass = f(2, 100);
  assert.equal(verifyFiniteDependenceRobustCollapseBound(r, p, 8, atoms).status, 'proof-mismatch');
});
