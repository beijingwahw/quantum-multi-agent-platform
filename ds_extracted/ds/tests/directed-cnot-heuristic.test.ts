import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  synthesizeDirectedCnotHeuristic as synth,
  verifyDirectedCnotHeuristicWitness as verify,
  type DirectedCnotHeuristicRequest,
} from '../src/research/directed-cnot-heuristic.js';
const row = (v: bigint, n: number) =>
  Array.from({ length: n }, (_, i) => ((v >> BigInt(i)) & 1n).toString()).join('');
const base: DirectedCnotHeuristicRequest = {
  contextId: 'directed-path',
  qubits: 4,
  targetRows: ['1000', '0100', '0010', '1001'],
  allowedArcs: [
    { control: 0, target: 1 },
    { control: 1, target: 2 },
    { control: 2, target: 3 },
  ],
  maxGatesPerCandidate: 10000,
  maxPreprocessingLayers: 8,
};
test('remote path restores intermediate wires and exactly replays target parity', () => {
  const r = synth(base);
  assert.equal(r.status, 'feasible');
  assert.equal(r.selected?.cnotCount, 8);
  assert.ok(r.selected?.layers);
  assert.equal(verify(base, r.selected.layers).valid, true);
  assert.equal(r.lowerBoundDepth, 3);
  const reverse = synth({ ...base, targetRows: ['1001', '0100', '0010', '0001'] });
  assert.equal(reverse.status, 'unreachable');
});
test('strongly connected directed cycle supports pivot swaps, while budget exhaustion never asserts unreachability', () => {
  const request = {
    ...base,
    allowedArcs: [...base.allowedArcs, { control: 3, target: 0 }],
    targetRows: ['0100', '1000', '0010', '0001'],
  };
  const r = synth(request);
  assert.ok(r.selected?.layers);
  assert.equal(verify(request, r.selected.layers).valid, true);
  assert.equal(synth({ ...request, maxGatesPerCandidate: 0 }).status, 'no-feasible-witness');
  assert.throws(
    () =>
      verify(request, [
        [
          { control: 0, target: 1 },
          { control: 1, target: 2 },
        ],
      ]),
    /exclusive|exclusivity/,
  );
});
test('128 seeded random maps replay exactly and retain the stronger Gaussian candidate', () => {
  let state = 40562;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16;
  for (let trial = 0; trial < 128; trial++) {
    const n = 2 + (trial % 7),
      arcs = Array.from({ length: n }, (_, i) => ({ control: i, target: (i + 1) % n }));
    const rows = Array.from({ length: n }, (_, i) => 1n << BigInt(i));
    for (let k = 0; k < 3 * n; k++) {
      const a = rand() % n,
        b = (a + 1 + (rand() % (n - 1))) % n;
      rows[b]! ^= rows[a]!;
    }
    const request = {
      ...base,
      qubits: n,
      allowedArcs: arcs,
      targetRows: rows.map((v) => row(v, n)),
    };
    const r = synth(request);
    assert.ok(r.selected?.layers);
    assert.equal(verify(request, r.selected.layers).valid, true);
    const gaussian = r.candidates.find((c) => c.strategy === 'gaussian')!;
    for (let basis = 0; basis < n; basis++) {
      const bits: number[] = Array.from({ length: n }, (_, i) => (i === basis ? 1 : 0));
      for (const layer of r.selected.layers)
        for (const g of layer) bits[g.target] = bits[g.target]! ^ bits[g.control]!;
      assert.deepEqual(
        bits,
        request.targetRows.map((mask) => Number(mask[basis])),
      );
    }
    assert.ok(r.selected.depth <= gaussian.depth!);
    if (r.selected.depth === gaussian.depth) assert.ok(r.selected.cnotCount <= gaussian.cnotCount);
  }
});
test('64-qubit identity and disjoint direct layers are bounded without exponential state search', () => {
  const n = 64,
    request = {
      ...base,
      qubits: n,
      allowedArcs: Array.from({ length: n / 2 }, (_, i) => ({ control: 2 * i, target: 2 * i + 1 })),
      targetRows: Array.from({ length: n }, (_, i) =>
        row((1n << BigInt(i)) | (i % 2 ? 1n << BigInt(i - 1) : 0n), n),
      ),
    };
  const r = synth(request);
  assert.equal(r.selected?.depth, 1);
  assert.equal(r.selected?.cnotCount, 32);
  assert.equal(r.depthOptimalityProven, true);
});

test('small exact BFS optima lie between directed lower bounds and the scalable witnesses', async () => {
  const { synthesizeExactCnotDepth } = await import('../src/research/exact-cnot-depth.js');
  let state = 717;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 16;
  for (let sample = 0; sample < 24; sample++) {
    const n = 3,
      allowedArcs = Array.from({ length: n }, (_, i) => ({ control: i, target: (i + 1) % n }));
    const rows = Array.from({ length: n }, (_, i) => 1 << i);
    for (let i = 0; i < sample % 9; i++) {
      const a = rand() % n,
        b = (a + 1 + (rand() % 2)) % n;
      rows[b]! ^= rows[a]!;
    }
    const r = synth({
      ...base,
      qubits: n,
      allowedArcs,
      targetRows: rows.map((v) => row(BigInt(v), n)),
    });
    const exact = synthesizeExactCnotDepth({
      contextId: base.contextId,
      qubits: n,
      allowedArcs,
      targetRows: rows,
      maxStates: 200,
      maxLayerApplications: 10000,
    });
    assert.equal(exact.status, 'optimal');
    assert.ok(
      r.selected !== null && r.lowerBoundDepth <= exact.depth! && exact.depth! <= r.selected.depth,
    );
    if (r.depthOptimalityProven) assert.equal(exact.depth, r.selected.depth);
  }
});
