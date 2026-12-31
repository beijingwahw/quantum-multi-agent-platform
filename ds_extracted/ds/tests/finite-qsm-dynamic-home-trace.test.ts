import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteQsmDynamicHomeTrace,
  type FiniteQsmDynamicHomeTraceRequest,
} from '../src/research/finite-qsm-dynamic-home-trace.js';
import { verifyFiniteQsmDynamicHomeTrace } from '../src/research/finite-qsm-dynamic-home-trace-replay.js';
const r: FiniteQsmDynamicHomeTraceRequest = {
  access: {
    objectIds: ['a', 'b', 'c'],
    maximumWork: 10000,
    operations: [
      { id: 'ab', gate: 'cx', operands: ['a', 'b'], durationTicks: 1 },
      { id: 'ac', gate: 'cx', operands: ['a', 'c'], durationTicks: 1 },
      { id: 'h', gate: 'h', operands: ['a'], durationTicks: 1 },
      { id: 'local', gate: 'cx', operands: ['a', 'b'], durationTicks: 1 },
      { id: 'back', gate: 'x', operands: ['a'], durationTicks: 1 },
      { id: 'remote', gate: 'cx', operands: ['a', 'c'], durationTicks: 1 },
    ],
  },
  initialObjectHomes: [
    { objectId: 'a', siteId: 'A' },
    { objectId: 'b', siteId: 'B' },
    { objectId: 'c', siteId: 'B' },
  ],
  sites: [
    {
      id: 'A',
      maximumDataQubits: 1,
      maximumLiveDestinationAuxiliaries: 1,
      maximumTotalResidentQubits: 2,
    },
    {
      id: 'B',
      maximumDataQubits: 3,
      maximumLiveDestinationAuxiliaries: 1,
      maximumTotalResidentQubits: 3,
    },
  ],
  directBellLinks: [{ a: 'A', b: 'B' }],
  steps: [
    { operationId: 'ab', executionSiteId: 'B', movesBefore: [] },
    { operationId: 'ac', executionSiteId: 'B', movesBefore: [] },
    {
      operationId: 'h',
      executionSiteId: 'B',
      movesBefore: [{ objectId: 'a', destinationSiteId: 'B' }],
    },
    { operationId: 'local', executionSiteId: 'B', movesBefore: [] },
    {
      operationId: 'back',
      executionSiteId: 'A',
      movesBefore: [{ objectId: 'a', destinationSiteId: 'A' }],
    },
    { operationId: 'remote', executionSiteId: 'B', movesBefore: [] },
  ],
  maximumWork: 100000,
};
test('dynamic QSM retires cat copy before teledata, keeps one home, and derives ideal pair and resident capacity', () => {
  const p = compileFiniteQsmDynamicHomeTrace(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.idealTeledataBellPairs, 2);
  assert.equal(p.certificate.idealCatBellPairs, 2);
  assert.equal(p.certificate.totalIdealDirectBellPairs, 4);
  assert.equal(p.certificate.reusedRemoteReadAccesses, 1);
  assert.equal(p.certificate.trace[2]?.eventsBefore[0]?.action, 'retire');
  assert.equal(p.certificate.trace[2]?.eventsBefore[1]?.action, 'move');
  assert.equal(p.certificate.finalObjectHomes[0]?.siteId, 'A');
  assert.deepEqual(p.certificate.peakResidentQubits, [
    { siteId: 'A', data: 1, auxiliary: 0, total: 1 },
    { siteId: 'B', data: 3, auxiliary: 1, total: 3 },
  ]);
  assert.equal(
    verifyFiniteQsmDynamicHomeTrace(r, p).status,
    'verified-declared-QSM-dynamic-home-trace',
  );
  const bad = structuredClone(p);
  bad.certificate.trace[2]!.eventsBefore.splice(0, 1);
  assert.equal(verifyFiniteQsmDynamicHomeTrace(r, bad).status, 'proof-mismatch');
  const blocked = {
    ...r,
    sites: r.sites.map((s) => (s.id === 'B' ? { ...s, maximumDataQubits: 2 } : s)),
  };
  assert.equal(
    compileFiniteQsmDynamicHomeTrace(blocked).status,
    'QSM-dynamic-home-destination-data-capacity-withheld',
  );
  const noMove = {
    ...r,
    steps: r.steps.map((s) => (s.operationId === 'h' ? { ...s, movesBefore: [] } : s)),
  };
  assert.equal(
    compileFiniteQsmDynamicHomeTrace(noMove).status,
    'QSM-dynamic-home-remote-exclusive-access-withheld',
  );
});
