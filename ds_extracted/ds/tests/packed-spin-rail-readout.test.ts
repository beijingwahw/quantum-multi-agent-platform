import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizePackedSpinRailReadout,
  type PackedSpinRailReadoutRequest,
} from '../src/research/packed-spin-rail-readout.js';
import { verifyPackedSpinRailReadout } from '../src/research/packed-spin-rail-readout-replay.js';
const r: PackedSpinRailReadoutRequest = {
  placement: {
    dataIds: ['d0', 'd1'],
    conveyorRails: [{ id: 'r', checkIds: ['x', 'y'] }],
    interactions: ['x', 'y'].flatMap((checkId) =>
      ['d0', 'd1'].map((dataId) => ({ id: checkId + dataId, checkId, dataId })),
    ),
    maximumWidth: 4,
    maximumPackedDotCount: 6,
    maximumPlacements: 100,
    maximumWork: 10000,
  },
  conveyorRailId: 'r',
  initialOffset: 0,
  eligibleReadoutOffsets: [0, 1, -1],
  sensorWindowPitch: 3,
  availableSensorWindows: [0],
  capacityPerWindowPerStop: 1,
  maximumStops: 3,
  maximumSequences: 100,
  maximumMatchingWork: 10000,
  maximumIndependentPlacementWork: 10000,
};
test('one sensor window capacity requires two stops; independent subset DP verifies zero travel optimum', () => {
  const p = optimizePackedSpinRailReadout(r);
  assert.ok(p.certificate);
  assert.deepEqual(p.certificate.stops, [0, 0]);
  assert.equal(p.certificate.totalTravel, 0);
  assert.equal(
    verifyPackedSpinRailReadout(r, p, 100000).status,
    'verified-optimal-declared-packed-spin-readout',
  );
  const bad = structuredClone(p);
  bad.certificate.assignments[1]!.stopIndex = bad.certificate.assignments[0]!.stopIndex;
  assert.equal(verifyPackedSpinRailReadout(r, bad, 100000).status, 'proof-mismatch');
  const q = { ...r, availableSensorWindows: [0, -1] },
    one = optimizePackedSpinRailReadout(q);
  assert.deepEqual(one.certificate?.stops, [-1]);
  assert.equal(one.certificate?.totalTravel, 2);
  assert.equal(
    verifyPackedSpinRailReadout(q, one, 100000).status,
    'verified-optimal-declared-packed-spin-readout',
  );
  assert.equal(
    verifyPackedSpinRailReadout(r, p, 1).status,
    'independent-packed-readout-work-withheld',
  );
  assert.equal(
    optimizePackedSpinRailReadout({ ...r, maximumSequences: 1 }).status,
    'packed-spin-readout-search-work-withheld',
  );
});
