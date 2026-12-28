import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateSyndromeSpacetimeCuts,
  type SyndromeSpacetimeCutRequest,
} from '../src/research/syndrome-spacetime-cut.js';
const bell: SyndromeSpacetimeCutRequest = {
  dataSites: ['a', 'b'],
  physicalSites: ['a', 'b'],
  stabilizers: [
    { x: '11', z: '00' },
    { x: '00', z: '11' },
  ],
  couplers: [{ a: 'a', b: 'b' }],
  layers: [],
  legCuts: [{ id: 'same', inputSide: ['a'], outputSide: ['a'] }],
  maxFlowWork: 100000,
};
test('Bell projector Choi rank requires two crossing bits, unlike an idle layer', () => {
  const r = evaluateSyndromeSpacetimeCuts(bell);
  assert.equal(r.choiStabilizerRank, 4);
  assert.equal(r.cuts[0]!.requiredSchmidtExponent, 2);
  assert.equal(r.cuts[0]!.minimumWireCut, 0);
  assert.equal(r.scheduleExcluded, true);
  const p = evaluateSyndromeSpacetimeCuts({ ...bell, layers: [[{ a: 'a', b: 'b' }]] });
  assert.equal(p.cuts[0]!.minimumWireCut, 2);
  assert.equal(p.scheduleExcluded, false);
  const q = evaluateSyndromeSpacetimeCuts({
    ...bell,
    stabilizers: [],
    legCuts: [{ id: 'asymmetric', inputSide: ['a'], outputSide: [] }],
  });
  assert.equal(q.cuts[0]!.requiredSchmidtExponent, 1);
  assert.equal(q.cuts[0]!.minimumWireCut, 1);
});
test('maximum flow gives the same min-cut as independent enumeration of every tensor assignment', () => {
  const sites = ['a', 'b', 'c'],
    layers = [[{ a: 'a', b: 'b' }], [{ a: 'b', b: 'c' }]];
  const m: SyndromeSpacetimeCutRequest = {
    dataSites: ['a', 'c'],
    physicalSites: sites,
    stabilizers: [{ x: '00', z: '11' }],
    couplers: [
      { a: 'a', b: 'b' },
      { a: 'b', b: 'c' },
    ],
    layers,
    legCuts: [],
    maxFlowWork: 100000,
  };
  // tensors: layer0 ab=0,c=1; layer1 a=2,bc=3; data legs a,c in/out.
  for (let cut = 1; cut < 15; cut++) {
    const inputSide = m.dataSites.filter((_, i) => cut & (1 << i)),
      outputSide = m.dataSites.filter((_, i) => cut & (1 << (2 + i)));
    const r = evaluateSyndromeSpacetimeCuts({
      ...m,
      legCuts: [{ id: 'one', inputSide, outputSide }],
    });
    let expected = 99;
    for (let s = 0; s < 16; s++) {
      const bit = (i: number) => Number(Boolean(s & (1 << i)));
      const terminals = [0, 1, 2, 3];
      let count = Number(bit(0) !== bit(2)) + Number(bit(0) !== bit(3)) + Number(bit(1) !== bit(3));
      for (const [i, t] of terminals.entries())
        count += Number(bit(t) !== Number(Boolean(cut & (1 << i))));
      expected = Math.min(expected, count);
    }
    assert.equal(r.cuts[0]!.minimumWireCut, expected);
  }
});
test('native matching, budget, and isotropy are required', () => {
  assert.throws(
    () =>
      evaluateSyndromeSpacetimeCuts({
        ...bell,
        layers: [
          [
            { a: 'a', b: 'b' },
            { a: 'a', b: 'b' },
          ],
        ],
      }),
    /share/,
  );
  assert.throws(
    () =>
      evaluateSyndromeSpacetimeCuts({
        ...bell,
        stabilizers: [
          { x: '10', z: '00' },
          { x: '00', z: '10' },
        ],
      }),
    /Noncommuting/,
  );
  const r = evaluateSyndromeSpacetimeCuts({
    ...bell,
    maxFlowWork: 1,
    layers: [[{ a: 'a', b: 'b' }]],
  });
  assert.equal(r.cuts[0]!.status, 'work-budget-exceeded');
  assert.equal(r.scheduleExcluded, false);
});
export function paperPatch() {
  const x = [3, 54, 216, 384],
    z = [27, 36, 72, 432],
    dataSites = Array.from({ length: 9 }, (_, i) => 'd' + i);
  const checks = [...x.map((s) => ({ s, x: true })), ...z.map((s) => ({ s, x: false }))],
    physicalSites = [...dataSites, ...checks.map((_, i) => 'c' + i)];
  const stabilizers = checks.map((v) => ({
    x: dataSites.map((_, i) => (v.x && v.s & (1 << i) ? '1' : '0')).join(''),
    z: dataSites.map((_, i) => (!v.x && v.s & (1 << i) ? '1' : '0')).join(''),
  }));
  const couplers = checks.flatMap(({ s }, i) =>
    dataSites.filter((_, j) => s & (1 << j)).map((b) => ({ a: 'c' + i, b })),
  );
  const masks = [
    [456, 457],
    [432, 436],
    [420, 484],
    [216, 472],
    [75, 79],
    [54, 55],
    [39, 295],
    [27, 91],
  ];
  const legCuts = masks.map(([a, b], i) => ({
    id: 'paper-' + i,
    inputSide: dataSites.filter((_, j) => a! & (1 << j)),
    outputSide: dataSites.filter((_, j) => b! & (1 << j)),
  }));
  return { dataSites, physicalSites, stabilizers, couplers, legCuts, maxFlowWork: 2000000 };
}
test('all eight asymmetric 3x3 surface-code cuts in Appendix F have exact Schmidt exponent four', () => {
  const m = paperPatch(),
    r = evaluateSyndromeSpacetimeCuts({ ...m, layers: [] });
  assert.equal(r.stabilizerRank, 8);
  assert.equal(r.choiStabilizerRank, 18);
  assert.deepEqual(
    r.cuts.map((c) => c.requiredSchmidtExponent),
    Array(8).fill(4),
  );
});

test('one of the paper spatial-only survivors is excluded by an asymmetric input/output cut', () => {
  const m = paperPatch();
  const encoded = [
    [-1, 1, 4, 7, 0, 2, 3, 5],
    [0, 4, 7, -1, 3, 5, 6, 8],
    [1, 5, 6, 8, 4, 2, 3, 7],
  ];
  const r = evaluateSyndromeSpacetimeCuts({
    ...m,
    layers: encoded.map((layer) =>
      layer.flatMap((j, i) => (j < 0 ? [] : [{ a: 'c' + i, b: 'd' + j }])),
    ),
  });
  assert.equal(r.scheduleExcluded, true);
  assert.ok(r.cuts.some((c) => c.status === 'excluded-by-spacetime-cut' && c.minimumWireCut < 4));
});
