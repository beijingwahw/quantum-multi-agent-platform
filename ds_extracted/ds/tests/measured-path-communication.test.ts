import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyMeasuredPathCommunication,
  type MeasuredPathCommunicationRequest,
} from '../src/research/measured-path-communication.js';
const model: MeasuredPathCommunicationRequest = {
  vertices: ['a', 'b', 'c', 'd', 'e'],
  measuredEdges: [
    { id: 'ab', left: 'a', right: 'b', parity: 1 },
    { id: 'bc', left: 'b', right: 'c', parity: 0 },
    { id: 'cd', left: 'c', right: 'd', parity: 1 },
  ],
  queries: [
    { id: 'ac', left: 'a', right: 'c' },
    { id: 'cd', left: 'c', right: 'd' },
    { id: 'ad', left: 'a', right: 'd' },
    { id: 'aa', left: 'a', right: 'a' },
    { id: 'ae', left: 'a', right: 'e' },
  ],
  boundaries: [['a'], ['d']],
  readoutModel: 'perfect-measured-parity',
};
test('two independent bits restore three overlapping path parities, but reveal a protected crossing', () => {
  const r = certifyMeasuredPathCommunication(model);
  assert.equal(r.communicationBits, 2);
  assert.deepEqual(
    r.queries.map((x) => x.parity),
    [1, 1, 0, 0, null],
  );
  assert.deepEqual(r.queries[2]?.basisIds, ['ac', 'cd']);
  assert.deepEqual(r.queries[3]?.basisIds, []);
  assert.deepEqual(r.boundaryCrossing, { left: 'a', right: 'd', edgeIds: ['ab', 'bc', 'cd'] });
  assert.equal(r.protectedCrossingAbsent, false);
  assert.equal(
    certifyMeasuredPathCommunication({ ...model, boundaries: [['a'], ['e']] })
      .protectedCrossingAbsent,
    true,
  );
  assert.throws(
    () =>
      certifyMeasuredPathCommunication({
        ...model,
        measuredEdges: [...model.measuredEdges, { id: 'ad', left: 'a', right: 'd', parity: 1 }],
      }),
    /Inconsistent/,
  );
});
test('independent exhaustive spin assignment output cardinality proves rank communication on seeded graphs', () => {
  let rng = 618;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  };
  const vertices = Array.from({ length: 6 }, (_, i) => String(i));
  for (let trial = 0; trial < 64; trial++) {
    const truth = vertices.map(() => draw(2));
    const edges = Array.from({ length: 5 }, (_, i) => ({
      id: String(i),
      left: String(i),
      right: String(i + 1),
      parity: (truth[i]! ^ truth[i + 1]!) as 0 | 1,
    })).filter(() => draw(3) !== 0);
    const queries = Array.from({ length: 8 }, (_, i) => ({
      id: String(i),
      left: String(draw(6)),
      right: String(draw(6)),
    }));
    const r = certifyMeasuredPathCommunication({
      ...model,
      vertices,
      measuredEdges: edges,
      queries,
      boundaries: [['0'], ['5']],
    });
    const available = r.queries.flatMap((q, i) => (q.status === 'available' ? [queries[i]!] : []));
    const outputs = new Set<string>();
    for (let state = 0; state < 64; state++) {
      outputs.add(
        available
          .map((q) => ((state >>> Number(q.left)) ^ (state >>> Number(q.right))) & 1)
          .join(''),
      );
    }
    assert.equal(outputs.size, 2 ** r.communicationBits);
    for (const [i, q] of r.queries.entries())
      if (q.status === 'available') {
        const input = queries[i]!;
        assert.equal(q.parity, truth[Number(input.left)]! ^ truth[Number(input.right)]!);
      }
  }
});
