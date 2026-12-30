import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateFtSyndromeAluCost,
  type FtSyndromeAluCostRequest,
} from '../src/research/ft-syndrome-alu-cost.js';
const r: FtSyndromeAluCostRequest = {
  layout: {
    previous: [
      { id: 'p', lanes: ['a', 'b', 'c', null] },
      { id: 'q', lanes: ['d'] },
    ],
    current: [
      { id: 'x', lanes: [null, 'a', 'b', 'c'] },
      { id: 'y', lanes: ['d'] },
    ],
    destinations: [
      { measurementId: 'a', bit: 0 },
      { measurementId: 'b', bit: 1 },
      { measurementId: 'c', bit: 2 },
      { measurementId: 'd', bit: 35 },
    ],
  },
  ticks: { shift: 2, xor: 3, mask: 1, combine: 2, store: 5 },
};
test('charge declared integer ALU operations for actual grouped and scalar packed syndrome replay', () => {
  const e = evaluateFtSyndromeAluCost(r);
  assert.deepEqual(e.grouped, { shifts: 3, xors: 2, masks: 2, combines: 0, stores: 2 });
  assert.deepEqual(e.scalar, { shifts: 8, xors: 4, masks: 4, combines: 2, stores: 2 });
  assert.equal(e.groupedSerialTicks, '24');
  assert.equal(e.scalarSerialTicks, '46');
  assert.equal(e.differenceTicks, '22');
  assert.throws(
    () => evaluateFtSyndromeAluCost({ ...r, ticks: { ...r.ticks, xor: -1 } }),
    /Invalid/,
  );
});
