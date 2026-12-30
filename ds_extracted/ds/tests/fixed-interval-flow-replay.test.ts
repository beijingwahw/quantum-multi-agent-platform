import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFixedIntervalCapacity,
  type FixedIntervalCapacityRequest,
} from '../src/research/fixed-interval-capacity-flow.js';
import { verifyFixedIntervalFlow } from '../src/research/fixed-interval-flow-replay.js';
const r: FixedIntervalCapacityRequest = {
  resources: 2,
  maxWork: 100000,
  tasks: [
    { id: 'A', start: 0, end: 4, value: 9 },
    { id: 'B', start: 0, end: 2, value: 6 },
    { id: 'C', start: 2, end: 4, value: 6 },
    { id: 'D', start: 1, end: 3, value: 11 },
    { id: 'E', start: 4, end: 5, value: -9 },
  ],
};
test('independent interval timeline arc and dual-potential replay rejects forged objective and capacity', () => {
  const e = optimizeFixedIntervalCapacity(r);
  assert.ok(e.certificate);
  assert.equal(verifyFixedIntervalFlow(r, e, 1000).status, 'verified-optimal');
  const bad = { ...e, certificate: { ...e.certificate, objectiveValue: '24' } };
  assert.equal(verifyFixedIntervalFlow(r, bad, 1000).status, 'proof-mismatch');
  const edge = {
    ...e,
    certificate: {
      ...e.certificate,
      arcs: e.certificate.arcs.map((a, i) => (i === 0 ? { ...a, capacity: 3 } : a)),
    },
  };
  assert.equal(verifyFixedIntervalFlow(r, edge, 1000).status, 'proof-mismatch');
  const potential = {
    ...e,
    certificate: { ...e.certificate, potentials: e.certificate.potentials.map(() => '0') },
  };
  assert.equal(verifyFixedIntervalFlow(r, potential, 1000).status, 'proof-mismatch');
  assert.equal(verifyFixedIntervalFlow(r, e, 1).status, 'replay-work-exhausted');
});
