import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateSyndromeWeightedCutBound,
  type SyndromeWeightedCutRequest,
} from '../src/research/syndrome-weighted-cut.js';

function rotatedSurface(h: number, w: number): SyndromeWeightedCutRequest {
  const data = Array.from({ length: h * w }, (_, i) => 'd' + i),
    stabilizers: Array<{ x: string; z: string }> = [],
    checks: Array<{ id: string; support: number[] }> = [];
  for (let i = -1; i < h; i++)
    for (let j = -1; j < w; j++) {
      const x = (i + j) % 2 !== 0;
      const full = i >= 0 && i < h - 1 && j >= 0 && j < w - 1;
      const horizontal = (i === -1 || i === h - 1) && j >= 0 && j < w - 1 && x;
      const vertical = (j === -1 || j === w - 1) && i >= 0 && i < h - 1 && !x;
      if (!full && !horizontal && !vertical) continue;
      const support = [i, i + 1].flatMap((y) =>
        [j, j + 1].filter((z) => y >= 0 && y < h && z >= 0 && z < w).map((z) => y * w + z),
      );
      const mask = data.map((_, k) => (support.includes(k) ? '1' : '0')).join(''),
        zero = '0'.repeat(data.length);
      stabilizers.push(x ? { x: mask, z: zero } : { x: zero, z: mask });
      checks.push({ id: 'c' + checks.length, support });
    }
  const physicalSites = [...data, ...checks.map((c) => c.id)],
    couplers = checks.flatMap((c) => c.support.map((d) => ({ a: c.id, b: data[d]! })));
  const top = [
    ...data.slice(0, w),
    ...checks.filter((c) => c.support.some((i) => i < w)).map((c) => c.id),
  ];
  const cuts = [0, 1].map((k) => ({
    id: 'parity' + k,
    side: [...top, ...data.slice(w, 2 * w).filter((_, i) => i % 2 === k)],
    availableSharedBellPairs: 0,
  }));
  return {
    dataSites: data,
    physicalSites,
    stabilizers,
    couplers,
    cuts,
    boundaryOperation: 'operator-schmidt-rank-at-most-two',
    targetDepth: 3,
    maxMatchingWork: 100000,
    minimumReferenceFidelity: { numerator: 1, denominator: 1 },
    cutWeights: cuts.map((c) => ({ cutId: c.id, weight: 1 })),
    maxExactMatchingStates: 100000,
  };
}
test('paper rotated surface Eq22 combines cuts sharing a row and rules out three layers', () => {
  for (const [h, w] of [
    [3, 3],
    [5, 5],
    [5, 7],
  ] as const) {
    const r = evaluateSyndromeWeightedCutBound(rotatedSurface(h, w));
    assert.equal(r.weightedRequiredCrossOperations, String(4 * w - 2));
    assert.equal(r.weightedDepthLower, '4');
    assert.equal(r.exactTargetRuledOut, true);
    assert.equal(
      BigInt(r.perLayerCapacityUpper.numerator),
      BigInt(w) * BigInt(r.perLayerCapacityUpper.denominator),
    );
  }
});
const triangle: SyndromeWeightedCutRequest = {
  dataSites: ['a', 'b', 'c'],
  physicalSites: ['a', 'b', 'c'],
  stabilizers: [
    { x: '000', z: '110' },
    { x: '000', z: '011' },
  ],
  couplers: [
    { a: 'a', b: 'b' },
    { a: 'b', b: 'c' },
    { a: 'c', b: 'a' },
  ],
  cuts: ['a', 'b', 'c'].map((id) => ({ id, side: [id], availableSharedBellPairs: 0 })),
  boundaryOperation: 'operator-schmidt-rank-at-most-two',
  targetDepth: 1,
  maxMatchingWork: 1000,
  minimumReferenceFidelity: { numerator: 1, denominator: 1 },
  cutWeights: ['a', 'b', 'c'].map((cutId) => ({ cutId, weight: 1 })),
  maxExactMatchingStates: 1000,
};
test('nonbipartite matching certificate improves loose vertex dual and budget does not claim optimum', () => {
  const r = evaluateSyndromeWeightedCutBound(triangle);
  assert.equal(r.exactMaximumWeight, '2');
  assert.deepEqual(r.dualUpperBound.capacity, { numerator: '6', denominator: '2' });
  assert.equal(r.weightedDepthLower, '2');
  const limited = evaluateSyndromeWeightedCutBound({ ...triangle, maxExactMatchingStates: 1 });
  assert.equal(limited.exactMatchingStatus, 'budget-exceeded');
  assert.equal(limited.exactMaximumWeight, null);
  assert.equal(limited.weightedDepthLower, '1');
});
test('a supplied dual must cover actual weighted graph edges', () => {
  assert.throws(
    () =>
      evaluateSyndromeWeightedCutBound({
        ...triangle,
        vertexPriceWitness: { denominator: 1, prices: [] },
      }),
    /does not cover/,
  );
  const r = evaluateSyndromeWeightedCutBound({
    ...triangle,
    vertexPriceWitness: {
      denominator: 1,
      prices: triangle.physicalSites.map((site) => ({ site, numerator: 1 })),
    },
  });
  assert.equal(r.exactMaximumWeight, '2');
  assert.throws(
    () =>
      evaluateSyndromeWeightedCutBound({
        ...triangle,
        cutWeights: [
          { cutId: 'a', weight: 1 },
          { cutId: 'a', weight: 2 },
          { cutId: 'c', weight: 1 },
        ],
      }),
    /duplicate/,
  );
});
