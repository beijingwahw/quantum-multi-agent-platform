import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { evaluateSyndromeSpacetimeCuts } from '../src/research/syndrome-spacetime-cut.js';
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
const legCut = (a: number, b: number, id: string) => ({
  id,
  inputSide: dataSites.filter((_, j) => a & (1 << j)),
  outputSide: dataSites.filter((_, j) => b & (1 << j)),
});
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
const legCuts = masks.map(([a, b], i) => legCut(a!, b!, 'asym-' + i));
const model = { dataSites, physicalSites, stabilizers, couplers, maxFlowWork: 20_000_000 };
const raw = JSON.parse(readFileSync(0, 'utf8'));
assert.equal(raw.matchings, 361);
assert.equal(raw.triples, 47045881);
assert.equal(raw.spatialPass, 104);
assert.equal(raw.asymmetricPass, 0);
let excluded = 0,
  comparisons = 0;
for (const survivor of raw.spatialSurvivors) {
  const layers = survivor.layers.map((layer: number[]) =>
    layer.flatMap((j, i) => (j < 0 ? [] : [{ a: 'c' + i, b: 'd' + j }])),
  );
  const r = evaluateSyndromeSpacetimeCuts({ ...model, layers, legCuts });
  assert.ok(r.scheduleExcluded);
  excluded++;
  for (const [i, c] of r.cuts.entries()) {
    assert.equal(c.requiredSchmidtExponent, 4);
    assert.notEqual(c.minimumWireCut, null);
    assert.ok(c.minimumWireCut! <= survivor.asymmetricUpper[i]);
    comparisons++;
  }
}
// The paper's four-layer construction, with corners TL,TR,BL,BR.
const four: Array<Array<{ a: string; b: string }>> = Array.from({ length: 4 }, () => []);
for (let i = -1; i < 3; i++)
  for (let j = -1; j < 3; j++) {
    const xx = (i + j) % 2 !== 0;
    const full = i >= 0 && i < 2 && j >= 0 && j < 2;
    const horizontal = (i === -1 || i === 2) && j >= 0 && j < 2 && xx;
    const vertical = (j === -1 || j === 2) && i >= 0 && i < 2 && !xx;
    if (!full && !horizontal && !vertical) continue;
    const corners = [
        [i, j],
        [i, j + 1],
        [i + 1, j],
        [i + 1, j + 1],
      ],
      support = corners.reduce(
        (s, [a, b]) => (a! >= 0 && a! < 3 && b! >= 0 && b! < 3 ? s | (1 << (a! * 3 + b!)) : s),
        0,
      );
    const c = checks.findIndex((v) => v.s === support && v.x === xx);
    assert.ok(c >= 0);
    for (const [k, [a, b]] of corners.entries())
      if (a! >= 0 && a! < 3 && b! >= 0 && b! < 3)
        four[k]!.push({ a: 'c' + c, b: 'd' + (a! * 3 + b!) });
  }
const positiveCuts = [];
for (let a = 1; a < 256; a++) positiveCuts.push(legCut(a, a, 'static-' + a));
for (let a = 1; a < 512; a++) {
  let bits = 0;
  for (let v = a; v; v &= v - 1) bits++;
  if (bits === 4)
    for (let b = 0; b < 9; b++)
      if (!(a & (1 << b))) positiveCuts.push(legCut(a, a | (1 << b), 'cross-' + a + '-' + b));
}
for (let i = 0; i < positiveCuts.length; i += 128) {
  const r = evaluateSyndromeSpacetimeCuts({
    ...model,
    layers: four,
    legCuts: positiveCuts.slice(i, i + 128),
  });
  assert.equal(r.scheduleExcluded, false);
  for (const c of r.cuts) assert.equal(c.status, 'not-excluded');
}
console.log(
  JSON.stringify({
    maximalMatchings: raw.matchings,
    orderedTriples: raw.triples,
    spatialSurvivors: raw.spatialPass,
    asymmetricSurvivors: raw.asymmetricPass,
    genericMinCutExcluded: excluded,
    genericComparisons: comparisons,
    fourLayerPositiveControlCuts: positiveCuts.length,
  }),
);
