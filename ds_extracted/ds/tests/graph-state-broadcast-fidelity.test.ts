import test from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyGraphStateBroadcastFidelity as certify,
  searchGraphStateBroadcastWitness as search,
} from '../src/research/graph-state-broadcast-fidelity.js';
function adjacency(n: number, edges: ReadonlyArray<readonly [number, number]>) {
  const matrix = Array.from({ length: n }, () => Array<string>(n).fill('0'));
  for (const [a, b] of edges) {
    matrix[a]![b] = '1';
    matrix[b]![a] = '1';
  }
  return matrix.map((row) => row.join(''));
}
const path = adjacency(4, [
  [0, 1],
  [1, 2],
  [2, 3],
]);
const witness = search({ adjacency: path, maxMasks: 16 });
const base = {
  adjacency: path,
  charlieVertex: 1,
  vertexCover: witness.vertexCover,
  cutSide: witness.cutSide,
  copies: 1,
  ghzDimension: '4',
  outgoingRecords: '2',
  maxIntegerBits: 128,
};
test('four-site path matches the paper exact common-source fidelity and both perfect-preparation resources', () => {
  assert.equal(witness.status, 'equal-witness-found');
  assert.equal(witness.coverSize, 2);
  assert.deepEqual(certify(base).optimalSquaredFidelity, { numerator: '1', denominator: '1' });
  assert.deepEqual(certify({ ...base, ghzDimension: '2' }).optimalSquaredFidelity, {
    numerator: '1',
    denominator: '2',
  });
  assert.deepEqual(certify({ ...base, outgoingRecords: '1' }).optimalSquaredFidelity, {
    numerator: '1',
    denominator: '2',
  });
  assert.deepEqual(
    certify({ ...base, copies: 3, ghzDimension: '64', outgoingRecords: '8' }).perfectRequirements,
    { ghzDimension: '64', outgoingRecords: '8', qubitGhzStates: 6, outgoingBits: 3 },
  );
});
test('triangle fails the equal cover and cut-rank condition; even cycle finds a valid witness', () => {
  const triangle = adjacency(3, [
      [0, 1],
      [1, 2],
      [0, 2],
    ]),
    t = search({ adjacency: triangle, maxMasks: 8 });
  assert.equal(t.status, 'no-equal-witness');
  assert.equal(t.coverSize, 2);
  assert.equal(t.cutRank, 1);
  assert.equal(
    certify({ ...base, adjacency: triangle, vertexCover: t.vertexCover, cutSide: t.cutSide })
      .status,
    'witness-ranks-differ',
  );
  const cycle = adjacency(4, [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
  ]);
  assert.equal(search({ adjacency: cycle, maxMasks: 16 }).status, 'equal-witness-found');
  assert.equal(search({ adjacency: path, maxMasks: 1 }).status, 'budget-exhausted');
  assert.throws(() => certify({ ...base, vertexCover: [1] }), /not a vertex cover/);
});
test('64 seeded small forests find exact equal witnesses matching independently counted minimum covers', () => {
  let seed = 751;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let k = 0; k < 64; k++) {
    const n = 2 + random(7),
      edges: Array<[number, number]> = [];
    for (let i = 1; i < n; i++) if (random(3) !== 0) edges.push([random(i), i]);
    const a = adjacency(n, edges),
      result = search({ adjacency: a, maxMasks: 1 << n });
    assert.equal(result.status, 'equal-witness-found');
    let cover = n;
    for (let m = 0; m < 1 << n; m++)
      if (edges.every(([i, j]) => m & (1 << i) || m & (1 << j)))
        cover = Math.min(
          cover,
          Array.from({ length: n }, (_, i) => m & (1 << i)).filter(Boolean).length,
        );
    assert.equal(result.coverSize, cover);
    assert.equal(result.cutRank, cover);
    const s = edges.some(([i, j]) => i === 0 || j === 0) ? 1 : 0;
    const audited = certify({
      ...base,
      adjacency: a,
      charlieVertex: 0,
      vertexCover: result.vertexCover,
      cutSide: result.cutSide,
      ghzDimension: (1n << BigInt(cover)).toString(),
      outgoingRecords: (1n << BigInt(cover - s)).toString(),
    });
    assert.deepEqual(audited.optimalSquaredFidelity, { numerator: '1', denominator: '1' });
  }
});
