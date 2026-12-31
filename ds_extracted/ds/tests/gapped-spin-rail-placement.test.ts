import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeGappedSpinRailPlacement,
  type GappedSpinRailPlacementRequest,
} from '../src/research/gapped-spin-rail-placement.js';
import { verifyGappedSpinRailPlacement } from '../src/research/gapped-spin-rail-placement-replay.js';
const r: GappedSpinRailPlacementRequest = {
  dataIds: ['a', 'b'],
  eligibleDataColumns: [0, 2],
  conveyorRails: [{ id: 'r', checkIds: ['x', 'y'], eligibleCheckSlots: [0, 2] }],
  interactions: ['x', 'y'].flatMap((checkId) =>
    ['a', 'b'].map((dataId) => ({ id: checkId + dataId, checkId, dataId })),
  ),
  maximumWidth: 10,
  maximumAllocatedDots: 16,
  maximumAbsoluteOffset: 4,
  maximumPlacements: 100,
  maximumWork: 10000,
};
test('gapped packed-board fixture accounts for all gaps and sweep: width seven, allocated dots ten', () => {
  const p = optimizeGappedSpinRailPlacement(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.placement.width, 7);
  assert.equal(p.certificate.placement.allocatedDots, 10);
  assert.equal(p.certificate.enumeratedPlacements, 4);
  assert.equal(
    verifyGappedSpinRailPlacement(r, p, 100000).status,
    'verified-optimal-declared-gapped-spin-rail-placement',
  );
  const q = {
      ...r,
      eligibleDataColumns: [3, 1, 0],
      conveyorRails: [{ ...r.conveyorRails[0]!, eligibleCheckSlots: [3, 1, 0] }],
    },
    v = optimizeGappedSpinRailPlacement(q);
  assert.equal(v.certificate?.placement.width, 4);
  assert.equal(v.certificate?.placement.allocatedDots, 6);
  assert.equal(v.certificate?.enumeratedPlacements, 36);
  assert.equal(
    verifyGappedSpinRailPlacement(q, v, 100000).status,
    'verified-optimal-declared-gapped-spin-rail-placement',
  );
  const bad = structuredClone(p);
  bad.certificate.placement.allocatedDots = 6;
  assert.equal(verifyGappedSpinRailPlacement(r, bad, 100000).status, 'proof-mismatch');
  assert.equal(
    optimizeGappedSpinRailPlacement({ ...r, maximumAllocatedDots: 9 }).status,
    'no-declared-gapped-spin-rail-placement',
  );
});
