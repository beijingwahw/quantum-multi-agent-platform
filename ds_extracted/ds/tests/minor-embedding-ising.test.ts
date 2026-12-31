import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  compileMinorEmbeddedIsing,
  decodeAlignedMinorIsingSample,
  type EmbeddedIsingRequest,
} from '../src/core/qpu/minor-embedding-ising.js';
import { exactBinary64Units } from '../src/utils/exact-binary64.js';
const r: EmbeddedIsingRequest = {
  topology: {
    solverName: 'fixture',
    graphId: 'g',
    numVariables: 8,
    orderedQubits: [7, 2, 3, 5],
    orderedCouplers: [
      [7, 2],
      [2, 3],
      [3, 5],
      [7, 5],
    ],
  },
  logicalLinear: [-2, 1],
  logicalQuadratic: [{ left: 0, right: 1, coefficient: 3 }],
  chains: [
    [7, 2],
    [3, 5],
  ],
  chainPenalties: [6, 5],
  maxPhysicalQubits: 4,
};
function energy(
  h: readonly number[],
  j: EmbeddedIsingRequest['logicalQuadratic'],
  s: readonly number[],
) {
  return (
    h.reduce((v, x, i) => v + x * s[i]!, 0) +
    j.reduce((v, x) => v + x.coefficient * s[x.left]! * s[x.right]!, 0)
  );
}
test('exact aligned energy including chain offset and strict decoded logical identity', () => {
  const p = compileMinorEmbeddedIsing(r),
    c = BigInt(p.alignedEnergyOffset.numerator);
  for (let m = 0; m < 4; m++) {
    const logical = [m & 1 ? 1 : -1, m & 2 ? 1 : -1],
      phys = [logical[0]!, logical[0]!, logical[1]!, logical[1]!];
    assert.equal(
      exactBinary64Units(energy(p.physicalLinear, p.physicalQuadratic, phys)) + c,
      exactBinary64Units(energy(r.logicalLinear, r.logicalQuadratic, logical)),
    );
    assert.deepEqual(decodeAlignedMinorIsingSample(p, phys), {
      logicalSpins: logical,
      brokenChains: [],
      aligned: true,
    });
  }
  assert.deepEqual(decodeAlignedMinorIsingSample(p, [1, -1, 1, 1]), {
    logicalSpins: null,
    brokenChains: [0],
    aligned: false,
  });
});
test('all ground states align under strict penalty on 40 independently enumerated physical Ising models', () => {
  for (let t = 0; t < 40; t++) {
    const h = [(t % 7) - 3, ((t * 3) % 7) - 3],
      j = ((t * 7) % 11) - 5;
    const q = {
      ...r,
      logicalLinear: h,
      logicalQuadratic: [{ left: 0, right: 1, coefficient: j }],
      chainPenalties: h.map((v) => Math.abs(v) + Math.abs(j) + 1),
    };
    const p = compileMinorEmbeddedIsing(q);
    const phys = Array.from({ length: 16 }, (_, m) =>
      Array.from({ length: 4 }, (_, i) => (m & (1 << i) ? 1 : -1)),
    );
    const list = phys.map((s) => energy(p.physicalLinear, p.physicalQuadratic, s)),
      min = Math.min(...list);
    for (const [i, s] of phys.entries())
      if (list[i] === min) assert.equal(decodeAlignedMinorIsingSample(p, s).aligned, true);
  }
});
test('insufficient exact chain margin, missing coupler, disconnect, overlap and malformed spin reject', () => {
  assert.throws(
    () => compileMinorEmbeddedIsing({ ...r, chainPenalties: [5, 5] }),
    /strictly above/,
  );
  assert.throws(
    () =>
      compileMinorEmbeddedIsing({
        ...r,
        chains: [
          [7, 3],
          [2, 5],
        ],
      }),
    /Disconnected/,
  );
  assert.throws(
    () =>
      compileMinorEmbeddedIsing({
        ...r,
        chains: [
          [7, 2],
          [2, 3],
        ],
      }),
    /overlapping/,
  );
  assert.throws(
    () =>
      compileMinorEmbeddedIsing({
        ...r,
        topology: {
          ...r.topology,
          orderedCouplers: [
            [7, 2],
            [3, 5],
          ],
        },
      }),
    /Missing logical/,
  );
  assert.throws(
    () => decodeAlignedMinorIsingSample(compileMinorEmbeddedIsing(r), [0, 1, 1, 1]),
    /Malformed/,
  );
});
