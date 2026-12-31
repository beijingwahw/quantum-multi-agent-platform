import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compileFiniteQsmFixedSiteAuxiliaryPlan,
  type FiniteQsmFixedSiteAuxiliaryPlanRequest,
} from '../src/research/finite-qsm-fixed-site-auxiliary-plan.js';
import { verifyFiniteQsmFixedSiteAuxiliaryPlan } from '../src/research/finite-qsm-fixed-site-auxiliary-plan-replay.js';
const r: FiniteQsmFixedSiteAuxiliaryPlanRequest = {
  access: {
    objectIds: ['a', 'b', 'c', 'd'],
    maximumWork: 10000,
    operations: [
      { id: 'init', gate: 'h', operands: ['a'], durationTicks: 1 },
      { id: 'ab', gate: 'cx', operands: ['a', 'b'], durationTicks: 2 },
      { id: 'ac', gate: 'cx', operands: ['a', 'c'], durationTicks: 2 },
      { id: 'fence', gate: 'h', operands: ['a'], durationTicks: 1 },
      { id: 'again', gate: 'cx', operands: ['a', 'b'], durationTicks: 2 },
      { id: 'other', gate: 'cx', operands: ['d', 'c'], durationTicks: 2 },
      { id: 'last', gate: 'cx', operands: ['a', 'c'], durationTicks: 2 },
    ],
  },
  sites: [
    { id: 'home', maximumLiveDestinationAuxiliaries: 0 },
    { id: 'remote', maximumLiveDestinationAuxiliaries: 1 },
  ],
  directBellLinks: [{ a: 'home', b: 'remote' }],
  objectHomes: [
    { objectId: 'a', siteId: 'home' },
    { objectId: 'd', siteId: 'home' },
    { objectId: 'b', siteId: 'remote' },
    { objectId: 'c', siteId: 'remote' },
  ],
  executionOrder: ['init', 'ab', 'ac', 'fence', 'again', 'other', 'last'],
  operationSites: [
    { operationId: 'init', siteId: 'home' },
    { operationId: 'ab', siteId: 'remote' },
    { operationId: 'ac', siteId: 'remote' },
    { operationId: 'fence', siteId: 'home' },
    { operationId: 'again', siteId: 'remote' },
    { operationId: 'other', siteId: 'remote' },
    { operationId: 'last', siteId: 'remote' },
  ],
  maximumPlannerWork: 100000,
};
test('QSM ideal remote read reuse, exclusive fence, limited destination memory, final retirement', () => {
  const p = compileFiniteQsmFixedSiteAuxiliaryPlan(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.idealDirectBellPairs, 4);
  assert.equal(p.certificate.remoteReadAccesses, 5);
  assert.equal(p.certificate.reusedRemoteReadAccesses, 1);
  assert.deepEqual(p.certificate.peakDestinationAuxiliaries, [
    { siteId: 'home', peak: 0 },
    { siteId: 'remote', peak: 1 },
  ]);
  assert.equal(p.certificate.steps[3]?.eventsBefore[0]?.reason, 'before-exclusive-write');
  assert.equal(p.certificate.steps[5]?.eventsBefore[0]?.reason, 'destination-capacity');
  assert.equal(p.certificate.finalRetirements.length, 1);
  assert.equal(
    verifyFiniteQsmFixedSiteAuxiliaryPlan(r, p).status,
    'verified-declared-QSM-fixed-site-auxiliary-plan',
  );
  const tampered = structuredClone(p);
  tampered.certificate.steps[3]!.eventsBefore.splice(0, 1);
  assert.equal(verifyFiniteQsmFixedSiteAuxiliaryPlan(r, tampered).status, 'proof-mismatch');
  assert.equal(
    compileFiniteQsmFixedSiteAuxiliaryPlan({ ...r, directBellLinks: [] }).status,
    'QSM-fixed-site-missing-direct-link-withheld',
  );
  const badOrder = {
    ...r,
    executionOrder: ['init', 'ab', 'fence', 'ac', 'again', 'other', 'last'],
  };
  assert.equal(
    compileFiniteQsmFixedSiteAuxiliaryPlan(badOrder).status,
    'QSM-fixed-site-conflicting-order-withheld',
  );
  const badSite = {
    ...r,
    operationSites: r.operationSites.map((s) =>
      s.operationId === 'ab' ? { ...s, siteId: 'home' } : s,
    ),
  };
  assert.equal(
    compileFiniteQsmFixedSiteAuxiliaryPlan(badSite).status,
    'QSM-fixed-site-remote-exclusive-access-withheld',
  );
  const noMem = {
    ...r,
    sites: r.sites.map((s) => ({ ...s, maximumLiveDestinationAuxiliaries: 0 })),
  };
  assert.equal(
    compileFiniteQsmFixedSiteAuxiliaryPlan(noMem).status,
    'QSM-fixed-site-destination-capacity-withheld',
  );
});
test('QSM diagonal operation needs both remote read representations simultaneously', () => {
  const a: FiniteQsmFixedSiteAuxiliaryPlanRequest = {
    ...r,
    access: {
      ...r.access,
      operations: [{ id: 'cp', gate: 'cp', operands: ['a', 'd'], durationTicks: 1 }],
    },
    executionOrder: ['cp'],
    operationSites: [{ operationId: 'cp', siteId: 'remote' }],
  };
  assert.equal(
    compileFiniteQsmFixedSiteAuxiliaryPlan(a).status,
    'QSM-fixed-site-destination-capacity-withheld',
  );
  const b = {
      ...a,
      sites: a.sites.map((s) =>
        s.id === 'remote' ? { ...s, maximumLiveDestinationAuxiliaries: 2 } : s,
      ),
    },
    p = compileFiniteQsmFixedSiteAuxiliaryPlan(b);
  assert.equal(p.certificate?.idealDirectBellPairs, 2);
  assert.equal(
    verifyFiniteQsmFixedSiteAuxiliaryPlan(b, p).status,
    'verified-declared-QSM-fixed-site-auxiliary-plan',
  );
});
