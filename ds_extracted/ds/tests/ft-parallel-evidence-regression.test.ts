import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parallelizeLayer,
  parallelEstimateFtCircuit,
  type CouplingEdge,
} from '../src/core/qpu/commutation-ft.js';
import { estimateFtCircuit, surfaceCode } from '../src/core/qpu/ft-estimate.js';
const edges: CouplingEdge[] = [
    [0, 1],
    [1, 2],
    [2, 3],
  ],
  profile = { logicalQubits: 4, couplings: 3, depth: 8 },
  code = surfaceCode(3);
test('parallel FT admission verifies declared counts, actual matching witness and lower-bound metadata', () => {
  const valid = parallelizeLayer(4, edges);
  assert.equal(parallelEstimateFtCircuit(profile, code, valid).partition.groupCount, 3);
  for (const bad of [
    { ...valid, groupCount: 0 },
    { ...valid, groups: valid.groups.slice(1), groupCount: valid.groupCount - 1 },
    { ...valid, lowerBound: 1, gap: valid.groupCount - 1 },
    { ...valid, bipartite: false },
    {
      ...valid,
      groups: [{ couplings: edges, fieldQubits: [0, 1, 2, 3] }],
      groupCount: 1,
      lowerBound: 1,
      gap: 0,
    },
  ])
    assert.throws(
      () => parallelEstimateFtCircuit(profile, code, bad),
      /partition|matching|coupling/i,
    );
  assert.throws(
    () => parallelEstimateFtCircuit({ ...profile, couplings: 4 }, code, valid),
    /coupling/i,
  );
  assert.throws(() => parallelizeLayer(4, [[0, 1, 99] as unknown as CouplingEdge]), /exactly/);
});
test('the actual ordered program interaction graph cannot be replaced by a same-edge-count partition', () => {
  const sameCount: CouplingEdge[] = [
      [0, 1],
      [0, 2],
      [0, 3],
    ],
    p = parallelizeLayer(4, sameCount);
  assert.throws(
    () => parallelEstimateFtCircuit(profile, code, p, {}, edges),
    /unknown edge|missing|graph/i,
  );
});
test('parallel factory count and issued partition evidence cannot overflow or be changed through aliases', () => {
  const p = parallelizeLayer(4, edges);
  const mutable = p as unknown as { groups: unknown[] };
  const result = parallelEstimateFtCircuit(profile, code, p);
  mutable.groups.length = 0;
  assert.equal(result.partition.groups.length, 3);
  const valid = parallelizeLayer(4, edges);
  const factory = {
    physicalQubits: 1,
    nsPerT: 2e17,
    epsilonPerT: 0,
    source: 'synthetic numeric boundary',
  };
  assert.ok(
    Number.isSafeInteger(
      estimateFtCircuit(profile, code, { tFactory: factory }).totalPhysicalQubits,
    ),
  );
  assert.throws(
    () => parallelEstimateFtCircuit(profile, code, valid, { tFactory: factory }),
    /safe integer|overflow/,
  );
});
