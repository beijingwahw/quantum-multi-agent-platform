import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  certifyQuboMinorEmbedding,
  type QuboMinorEmbeddingRequest,
} from '../src/research/decoembedder-minor.js';
const q: QuboMinorEmbeddingRequest = {
  qubo: {
    linear: [0, 0, 0, 0],
    quadratic: [
      { left: 0, right: 1, coefficient: -3 },
      { left: 2, right: 3, coefficient: 1 },
      { left: 0, right: 2, coefficient: 4 },
    ],
    offset: 0,
    blocks: [
      [0, 1],
      [2, 3],
    ],
    residualBits: [],
    maxWork: 1000,
  },
  topology: {
    id: 'path',
    vertices: [10, 20, 30],
    edges: [
      [10, 20],
      [20, 30],
    ],
  },
  maxPhysicalQubitsPerBlock: 3,
  maxChainLength: 2,
  embeddings: [
    [
      { variable: 0, chain: [10, 20] },
      { variable: 1, chain: [30] },
    ],
    [
      { variable: 2, chain: [10] },
      { variable: 3, chain: [20] },
    ],
  ],
};
test('independent minor chains witness all retained interactions and sequential hardware reuse', () => {
  const a = certifyQuboMinorEmbedding(q);
  assert.equal(a.peakPhysicalQubits, 3);
  assert.equal(a.sumBlockPhysicalQubits, 5);
  assert.deepEqual(a.reports[0]!.requiredCouplers, [{ left: 0, right: 1, physicalEdge: [20, 30] }]);
  assert.equal(a.plan.centered.globalGapUpper.rounded, 2);
});
test('disconnected, overlapping and missing coupler or resource violation fail closed', () => {
  const first = (a: QuboMinorEmbeddingRequest['embeddings'][number]) => ({
    ...q,
    embeddings: [a, q.embeddings[1]!],
  });
  assert.throws(
    () =>
      certifyQuboMinorEmbedding(
        first([
          { variable: 0, chain: [10, 30] },
          { variable: 1, chain: [20] },
        ]),
      ),
    /Disconnected/,
  );
  assert.throws(
    () =>
      certifyQuboMinorEmbedding(
        first([
          { variable: 0, chain: [10, 20] },
          { variable: 1, chain: [20] },
        ]),
      ),
    /overlapping/,
  );
  assert.throws(
    () =>
      certifyQuboMinorEmbedding(
        first([
          { variable: 0, chain: [10] },
          { variable: 1, chain: [30] },
        ]),
      ),
    /Missing hardware coupler/,
  );
  assert.throws(
    () => certifyQuboMinorEmbedding({ ...q, maxPhysicalQubitsPerBlock: 2 }),
    /physical qubit budget/,
  );
});
