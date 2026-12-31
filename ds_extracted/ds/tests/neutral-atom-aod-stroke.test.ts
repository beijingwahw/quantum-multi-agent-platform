import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyNeutralAtomAodStroke as verify,
  type NeutralAtomAodStrokeRequest,
} from '../src/research/neutral-atom-aod-stroke.js';
const r: NeutralAtomAodStrokeRequest = {
  contextId: 'stroke',
  coordinateUnit: 'grid',
  tickUnit: 'tick',
  minimumSeparation: 1,
  maximumSpeedUnitsPerTick: 10,
  startTick: 0,
  endTick: 2,
  atoms: [
    { id: 'a', from: [0, 0], to: [2, 0], carriedByAod: true },
    { id: 'b', from: [0, 3], to: [2, 3], carriedByAod: true },
  ],
};
test('common columns remain common; a geometrically safe split is still AOD-inadmissible', () => {
  assert.equal(verify(r).admitted, true);
  const a = verify({ ...r, atoms: [r.atoms[0]!, { ...r.atoms[1]!, to: [3, 3] }] });
  assert.equal(a.geometry.geometryAdmitted, true);
  assert.equal(a.columnViolations, 1);
  assert.equal(a.admitted, false);
});
test('line-order reversal and collision with uncarried stationary atom are distinguished', () => {
  const reversal = verify({
    ...r,
    atoms: [
      { id: 'a', from: [0, 0], to: [4, 0], carriedByAod: true },
      { id: 'b', from: [4, 3], to: [0, 3], carriedByAod: true },
    ],
  });
  assert.equal(reversal.geometry.geometryAdmitted, true);
  assert.equal(reversal.columnViolations, 1);
  const collision = verify({
    ...r,
    atoms: [
      { id: 'a', from: [0, 0], to: [4, 0], carriedByAod: true },
      { id: 'b', from: [2, 0], to: [2, 0], carriedByAod: false },
    ],
  });
  assert.equal(collision.columnViolations, 0);
  assert.equal(collision.geometry.collisionIntervals, 1);
  assert.equal(collision.admitted, false);
  assert.throws(
    () => verify({ ...r, atoms: [{ ...r.atoms[0]!, carriedByAod: false }] }),
    /teleport/,
  );
});
