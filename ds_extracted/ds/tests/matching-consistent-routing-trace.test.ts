import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  verifyMatchingRoutingTrace,
  type MatchingRoutingTrace,
} from '../src/research/matching-consistent-routing-trace.js';
const initial = ['a', 'b', 'c', 'd'],
  swapped = ['b', 'a', 'c', 'd'];
const gate = { id: 'cd', canonicalGate: 'CNOT', logicalA: 'c', logicalB: 'd' };
const trace: MatchingRoutingTrace = {
  contextId: 'trace',
  physicalSites: ['0', '1', '2', '3'],
  couplingEdges: [
    ['0', '1'],
    ['1', '2'],
    ['2', '3'],
    ['0', '3'],
  ],
  initialOccupants: initial,
  finalOccupants: swapped,
  inputLayers: [[gate]],
  layers: [
    {
      before: initial,
      after: swapped,
      swaps: [['0', '1']],
      gates: [{ ...gate, physicalA: '2', physicalB: '3' }],
    },
  ],
};
test('SWAP concurrently with resource-disjoint gate is exact, with replayed boundary and resource ledger', () => {
  const got = verifyMatchingRoutingTrace(trace);
  assert.equal(got.valid, true);
  assert.equal(
    verifyMatchingRoutingTrace({
      ...trace,
      layers: [
        { ...trace.layers[0]!, gates: [{ ...trace.layers[0]!.gates[0]!, canonicalGate: 'CZ' }] },
      ],
    }).valid,
    false,
  );
  assert.deepEqual(got.resourceLedger, {
    depth: 1,
    swaps: 1,
    swapLayers: 1,
    mixedLayers: 1,
    gateCount: 1,
    inputLayerCount: 1,
  });
  assert.equal(
    verifyMatchingRoutingTrace({
      ...trace,
      layers: [
        { before: initial, after: swapped, swaps: [['0', '1']], gates: [] },
        { before: swapped, after: swapped, swaps: [], gates: trace.layers[0]!.gates },
      ],
    }).resourceLedger?.depth,
    2,
  );
  assert.notEqual(
    got.traceDigest,
    verifyMatchingRoutingTrace({ ...trace, contextId: 'different' }).traceDigest,
  );
});
test('cyclic layout transition, resource conflict, missing gate and wrong output layout are rejected', () => {
  const rotated = ['d', 'a', 'b', 'c'];
  assert.equal(
    verifyMatchingRoutingTrace({
      ...trace,
      finalOccupants: rotated,
      inputLayers: [],
      layers: [{ before: initial, after: rotated, swaps: [['0', '1']], gates: [] }],
    }).reason,
    'nonmatching-layout-transition',
  );
  const conflict = { id: 'ab', canonicalGate: 'CNOT', logicalA: 'a', logicalB: 'b' };
  assert.equal(
    verifyMatchingRoutingTrace({
      ...trace,
      inputLayers: [[conflict]],
      layers: [{ ...trace.layers[0]!, gates: [{ ...conflict, physicalA: '0', physicalB: '1' }] }],
    }).reason,
    'gate-semantics-layout-or-resource-conflict',
  );
  assert.equal(
    verifyMatchingRoutingTrace({ ...trace, layers: [{ ...trace.layers[0]!, swaps: [] }] }).reason,
    'declared-swaps-do-not-realize-layout',
  );
  assert.equal(
    verifyMatchingRoutingTrace({ ...trace, layers: [{ ...trace.layers[0]!, gates: [] }] }).reason,
    'missing-input-gate',
  );
  assert.equal(
    verifyMatchingRoutingTrace({ ...trace, finalOccupants: initial }).reason,
    'final-layout-mismatch',
  );
  assert.equal(
    verifyMatchingRoutingTrace({ ...trace, layers: [{ ...trace.layers[0]!, before: swapped }] })
      .reason,
    'stale-boundary-layout',
  );
});
test('input layer may split but never execute a later logical layer early', () => {
  const ab = { id: 'ab', canonicalGate: 'CNOT', logicalA: 'a', logicalB: 'b' },
    cd = { ...gate },
    bc = { id: 'bc', canonicalGate: 'CNOT', logicalA: 'b', logicalB: 'c' };
  const p = (g: typeof gate, physicalA: string, physicalB: string) => ({
    ...g,
    physicalA,
    physicalB,
  });
  const split: MatchingRoutingTrace = {
    ...trace,
    finalOccupants: initial,
    inputLayers: [[ab, cd], [bc]],
    layers: [
      { before: initial, after: initial, swaps: [], gates: [p(cd, '2', '3')] },
      { before: initial, after: initial, swaps: [], gates: [p(ab, '0', '1')] },
      { before: initial, after: initial, swaps: [], gates: [p(bc, '1', '2')] },
    ],
  };
  assert.equal(verifyMatchingRoutingTrace(split).valid, true);
  assert.equal(
    verifyMatchingRoutingTrace({
      ...split,
      layers: [split.layers[0]!, split.layers[2]!, split.layers[1]!],
    }).valid,
    false,
  );
});
