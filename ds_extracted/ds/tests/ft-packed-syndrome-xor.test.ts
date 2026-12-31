import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compilePackedSyndromeXor,
  type PackedSyndromeXorRequest,
} from '../src/research/ft-packed-syndrome-xor.js';
const r: PackedSyndromeXorRequest = {
  previous: [
    { id: 'p', lanes: ['a', 'b', 'c', null] },
    { id: 'q', lanes: ['d'] },
  ],
  current: [
    { id: 'x', lanes: [null, 'a', 'b', 'c'] },
    { id: 'y', lanes: ['d', 'new'] },
  ],
  destinations: [
    { measurementId: 'a', bit: 0 },
    { measurementId: 'b', bit: 1 },
    { measurementId: 'c', bit: 2 },
    { measurementId: 'd', bit: 35 },
  ],
};
test('group shifted contiguous repeated syndromes and replay all finite readout patterns against scalar semantics', () => {
  const e = compilePackedSyndromeXor(r);
  assert.equal(e.groupedXorOperations, 2);
  assert.equal(e.scalarXorOperations, 4);
  for (let p = 0; p < 16; p++)
    for (let x = 0; x < 16; x++)
      for (let q = 0; q < 2; q++)
        for (let y = 0; y < 4; y++) {
          assert.deepEqual(
            e.execute({ p: String(p), q: String(q) }, { x: String(x), y: String(y) }),
            [
              { word: 0, value: String((p ^ (x >> 1)) & 7) },
              { word: 1, value: String((q ^ (y & 1)) << 3) },
            ],
          );
        }
  assert.throws(
    () => compilePackedSyndromeXor({ ...r, destinations: r.destinations.slice(1) }),
    /Incomplete/,
  );
  assert.throws(
    () =>
      compilePackedSyndromeXor({
        ...r,
        destinations: r.destinations.map((d) => ({ ...d, bit: 0 })),
      }),
    /colliding/,
  );
  assert.throws(() => e.execute({ p: '4294967296', q: '0' }, { x: '0', y: '0' }), /unsigned/);
});
