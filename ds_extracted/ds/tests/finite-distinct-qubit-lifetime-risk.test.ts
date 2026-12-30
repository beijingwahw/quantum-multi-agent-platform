import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteDistinctQubitLifetimeRisk } from '../src/research/finite-distinct-qubit-lifetime-risk.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('distinct logical lifetime risk includes transition failures and distinguishes temporal assumptions', () => {
  const r = {
      logicalQubits: 2,
      windows: [
        {
          id: 'w1',
          gateIdleFailureUpperBounds: [f(1, 10), f(0, 1)],
          precedingTransitionFailureUpperBounds: [f(0, 1), f(0, 1)],
        },
        {
          id: 'w2',
          gateIdleFailureUpperBounds: [f(1, 10), f(0, 1)],
          precedingTransitionFailureUpperBounds: [f(1, 10), f(1, 20)],
        },
      ],
      blocks: [
        { id: 'a', qubits: [0], collapseThreshold: 1 },
        { id: 'b', qubits: [1], collapseThreshold: 1 },
      ],
      circuitCollapseThreshold: 1,
      circuitRiskBudget: f(1, 3),
      maxIntegerBits: 128,
    },
    a = certifyFiniteDistinctQubitLifetimeRisk({
      ...r,
      temporalDependence: 'independent-exposure-events',
    }),
    b = certifyFiniteDistinctQubitLifetimeRisk({
      ...r,
      temporalDependence: 'arbitrary-dependence',
    });
  assert.deepEqual(a.certificate?.lifetimeFailureUpperBounds, [f(271, 1000), f(1, 20)]);
  assert.deepEqual(b.certificate?.lifetimeFailureUpperBounds, [f(3, 10), f(1, 20)]);
  assert.equal(a.certificate?.admitted, true);
  assert.equal(b.certificate?.admitted, false);
});
