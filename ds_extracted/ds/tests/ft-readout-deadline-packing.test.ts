import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  packFtReadoutDeadlines as pack,
  type FtReadoutDeadlinePackingRequest,
} from '../src/research/ft-readout-deadline-packing.js';
const r: FtReadoutDeadlinePackingRequest = {
  contextId: 'deadline',
  releaseTick: 4,
  unpackPerBitTicks: 2,
  decodePerPacketTicks: 1,
  maxLanes: 4,
  maxPackets: 10,
  maxStates: 10000,
  maxWork: 100000,
  readouts: [
    { id: 'late1', classicalBit: 0, deadlineTick: 20 },
    { id: 'late2', classicalBit: 1, deadlineTick: 20 },
    { id: 'late3', classicalBit: 2, deadlineTick: 20 },
    { id: 'critical', classicalBit: 3, deadlineTick: 9 },
  ],
};
test('deadline-sorted exact packing closes critical feedback with minimum packet count', () => {
  const a = pack(r);
  assert.equal(a.minimumPackets, 2);
  assert.equal(a.packets[0]?.readouts[0]?.id, 'critical');
  assert.equal(a.packets[0]?.decoderCompletionTick, '7');
  assert.equal(a.hostLaunchFeasibilityProved, false);
  assert.equal(pack({ ...r, maxPackets: 1 }).status, 'infeasible-declared-deadlines');
});
test('independent exhaustive permutation and partition census matches the minimum on small cases', () => {
  for (let trial = 0; trial < 40; trial++) {
    const n = 2 + (trial % 5),
      q = {
        ...r,
        releaseTick: 0,
        unpackPerBitTicks: trial % 3,
        decodePerPacketTicks: 1 + (trial % 3),
        maxLanes: 1 + (trial % 4),
        readouts: Array.from({ length: n }, (_, i) => ({
          id: String(i),
          classicalBit: i,
          deadlineTick: 3 + ((i * 7 + trial * 3) % 20),
        })),
      };
    let minimum = Infinity;
    const used = new Set<number>(),
      order: number[] = [];
    function parts(i: number, reader: number, decoder: number, count: number) {
      if (i === n) {
        minimum = Math.min(minimum, count);
        return;
      }
      for (let k = 1; k <= q.maxLanes && i + k <= n; k++) {
        const endReader = reader + k * q.unpackPerBitTicks,
          endDecoder = Math.max(decoder, endReader) + q.decodePerPacketTicks;
        if (order.slice(i, i + k).every((j) => q.readouts[j]!.deadlineTick >= endDecoder))
          parts(i + k, endReader, endDecoder, count + 1);
      }
    }
    function permutations() {
      if (order.length === n) {
        parts(0, 0, 0, 0);
        return;
      }
      for (let j = 0; j < n; j++)
        if (!used.has(j)) {
          used.add(j);
          order.push(j);
          permutations();
          order.pop();
          used.delete(j);
        }
    }
    permutations();
    assert.equal(pack(q).minimumPackets, minimum === Infinity ? null : minimum);
  }
});
