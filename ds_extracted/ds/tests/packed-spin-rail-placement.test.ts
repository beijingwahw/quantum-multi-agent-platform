import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizePackedSpinRailPlacement,
  type PackedSpinRailPlacementRequest,
} from '../src/research/packed-spin-rail-placement.js';
import { verifyPackedSpinRailPlacement } from '../src/research/packed-spin-rail-placement-replay.js';
const r: PackedSpinRailPlacementRequest = {
  dataIds: ['d0', 'd1'],
  conveyorRails: [{ id: 'r', checkIds: ['x', 'y'] }],
  interactions: ['x', 'y'].flatMap((checkId) =>
    ['d0', 'd1'].map((dataId) => ({ id: checkId + dataId, checkId, dataId })),
  ),
  maximumWidth: 4,
  maximumPackedDotCount: 6,
  maximumPlacements: 100,
  maximumWork: 10000,
};
test('complete packed two by two check/data graph has exact width four and swept dots six', () => {
  const p = optimizePackedSpinRailPlacement(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.placement.width, 4);
  assert.equal(p.certificate.placement.packedDotCount, 6);
  assert.equal(p.certificate.enumeratedPlacements, 4);
  assert.equal(
    verifyPackedSpinRailPlacement(r, p, 10000).status,
    'verified-optimal-declared-packed-spin-rail-placement',
  );
  const bad = structuredClone(p);
  bad.certificate.placement.width = 3;
  assert.equal(verifyPackedSpinRailPlacement(r, bad, 10000).status, 'proof-mismatch');
  assert.equal(
    verifyPackedSpinRailPlacement(r, p, 1).status,
    'independent-packed-spin-placement-work-withheld',
  );
  assert.equal(
    optimizePackedSpinRailPlacement({ ...r, maximumWidth: 3 }).status,
    'no-declared-packed-spin-rail-placement',
  );
  assert.equal(
    optimizePackedSpinRailPlacement({ ...r, maximumPlacements: 3 }).status,
    'packed-spin-rail-placement-work-withheld',
  );
});
test('two independent conveyor rails obey separate swept extents and common packed optimization', () => {
  const q = {
    ...r,
    dataIds: ['a', 'b', 'c'],
    conveyorRails: [
      { id: 'x', checkIds: ['x0', 'x1'] },
      { id: 'z', checkIds: ['z0'] },
    ],
    interactions: [
      { id: '1', checkId: 'x0', dataId: 'a' },
      { id: '2', checkId: 'x0', dataId: 'b' },
      { id: '3', checkId: 'x1', dataId: 'b' },
      { id: '4', checkId: 'x1', dataId: 'c' },
      { id: '5', checkId: 'z0', dataId: 'b' },
    ],
    maximumWidth: 6,
    maximumPackedDotCount: 12,
  };
  const p = optimizePackedSpinRailPlacement(q);
  assert.equal(p.certificate?.enumeratedPlacements, 12);
  assert.equal(
    verifyPackedSpinRailPlacement(q, p, 10000).status,
    'verified-optimal-declared-packed-spin-rail-placement',
  );
});
