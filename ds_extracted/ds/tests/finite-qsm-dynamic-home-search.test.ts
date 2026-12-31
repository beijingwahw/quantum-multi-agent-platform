import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  searchFiniteQsmDynamicHome,
  type FiniteQsmDynamicHomeSearchRequest,
} from '../src/research/finite-qsm-dynamic-home-search.js';
import { verifyFiniteQsmDynamicHomeSearch } from '../src/research/finite-qsm-dynamic-home-search-replay.js';
test('finite QSM sequential search chooses one data move instead of cat retirement and recreation', () => {
  const r: FiniteQsmDynamicHomeSearchRequest = {
    common: {
      access: {
        objectIds: ['a', 'b', 'c'],
        maximumWork: 10000,
        operations: [
          { id: 'ab', gate: 'cx', operands: ['a', 'b'], durationTicks: 1 },
          { id: 'ac', gate: 'cx', operands: ['a', 'c'], durationTicks: 1 },
          { id: 'h', gate: 'h', operands: ['a'], durationTicks: 1 },
          { id: 'again', gate: 'cx', operands: ['a', 'b'], durationTicks: 1 },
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
      maximumWork: 10000,
    },
    executionOrder: ['ab', 'ac', 'h', 'again'],
    maximumSearchNodes: 10000,
    maximumCompletePlans: 4096,
    maximumAggregateTraceWork: 100000000,
  };
  const p = searchFiniteQsmDynamicHome(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selected?.totalIdealDirectBellPairs, 1);
  assert.equal(p.certificate.selected?.replay.certificate?.idealTeledataBellPairs, 1);
  assert.equal(p.certificate.globalAuxiliaryEvictionOptimumEstablished, false);
  assert.ok(p.certificate.feasiblePlans > 0);
  assert.ok(p.certificate.infeasibleDeclaredResourcePlans > 0);
  assert.equal(
    verifyFiniteQsmDynamicHomeSearch(r, p).status,
    'verified-declared-QSM-dynamic-home-search',
  );
  const short = { ...r, maximumSearchNodes: 1 };
  assert.equal(searchFiniteQsmDynamicHome(short).certificate, null);
  const bad = structuredClone(p);
  bad.certificate.examinedCompletePlans++;
  assert.equal(verifyFiniteQsmDynamicHomeSearch(r, bad).status, 'proof-mismatch');
});
