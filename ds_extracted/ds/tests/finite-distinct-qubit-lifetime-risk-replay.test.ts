import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyFiniteDistinctQubitLifetimeRisk } from '../src/research/finite-distinct-qubit-lifetime-risk.js';
import { verifyFiniteDistinctQubitLifetimeRisk } from '../src/research/finite-distinct-qubit-lifetime-risk-replay.js';
const f = (n: number, d: number) => ({ numerator: String(n), denominator: String(d) });
test('independent lifetime risk replay rejects omitted transition and changed dependence', () => {
  const base = {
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
  };
  for (const temporalDependence of [
    'independent-exposure-events',
    'arbitrary-dependence',
  ] as const) {
    const r = { ...base, temporalDependence },
      p = certifyFiniteDistinctQubitLifetimeRisk(r),
      q = verifyFiniteDistinctQubitLifetimeRisk(r, p, 2);
    assert.equal(q.status, 'verified-finite-distinct-qubit-lifetime-risk');
    const bad = structuredClone(p);
    if (!bad.certificate) throw new Error('missing lifetime risk');
    bad.certificate.lifetimeFailureUpperBounds[0] = f(1, 10);
    assert.equal(verifyFiniteDistinctQubitLifetimeRisk(r, bad, 2).status, 'proof-mismatch');
  }
});
