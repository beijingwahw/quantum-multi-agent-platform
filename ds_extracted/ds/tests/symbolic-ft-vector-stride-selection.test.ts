import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectSymbolicFtVectorStride,
  type SymbolicFtVectorStrideSelectionRequest,
} from '../src/research/symbolic-ft-vector-stride-selection.js';
const r: SymbolicFtVectorStrideSelectionRequest = {
  minimumStride: 6,
  maximumStride: 10,
  maxAttempts: 5,
  template: {
    contextId: 'stride-selection',
    vectorRegisterBits: 128,
    addressElementBits: 8,
    registerGrouping: 1,
    maximumPacketsPerCycle: 10,
    maximumOperandLoadsPerCycle: 40,
    maximumReadoutBitsPerCycle: 4,
    affineSchedule: { xorStartsPerCycle: 1, xorLatency: 2, maxNodes: 20 },
    frame: {
      qubits: 3,
      externalBits: [],
      maxParityWork: 1000,
      operations: [
        {
          id: 'a',
          kind: 'measure',
          cycle: 0,
          qubit: 0,
          basis: 'Z',
          rawBit: 'a.raw',
          logicalBit: 'a.logical',
          latency: 1,
        },
        {
          id: 'b',
          kind: 'measure',
          cycle: 0,
          qubit: 1,
          basis: 'Z',
          rawBit: 'b.raw',
          logicalBit: 'b.logical',
          latency: 1,
        },
        {
          id: 'track',
          kind: 'correction',
          cycle: 1,
          qubit: 2,
          x: { constant: 1, bits: ['a.logical', 'b.logical'] },
          z: { constant: 0, bits: [] },
        },
        { id: 't', kind: 'gate', cycle: 1, gate: 't', qubits: [2] },
      ],
    },
  },
};
test('minimum admitted deterministic symbolic-vector stride replays shorter late candidates', () => {
  const e = selectSymbolicFtVectorStride(r);
  assert.equal(e.status, 'certified-minimum-admitted-stride');
  assert.equal(e.certificate?.selectedStride, 7);
  assert.deepEqual(
    e.checked.map((x) => [x.stride, x.status]),
    [
      [6, 'classical-deadline-missed'],
      [7, 'lowered'],
    ],
  );
  assert.equal(e.certificate?.compilation.vector.meetsDeclaredCapacity, true);
  assert.equal(
    selectSymbolicFtVectorStride({ ...r, maxAttempts: 1 }).status,
    'attempt-budget-exhausted',
  );
  assert.equal(
    selectSymbolicFtVectorStride({ ...r, maximumStride: 6 }).status,
    'no-admitted-stride-in-declared-window',
  );
  assert.equal(
    selectSymbolicFtVectorStride({
      ...r,
      template: { ...r.template, affineSchedule: { ...r.template.affineSchedule, maxNodes: 0 } },
    }).status,
    'compilation-budget-exhausted',
  );
});
