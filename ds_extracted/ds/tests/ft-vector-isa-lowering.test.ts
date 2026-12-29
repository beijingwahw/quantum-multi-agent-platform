import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lowerFtVectorIsa as lower,
  type FtVectorIsaRequest,
} from '../src/research/ft-vector-isa-lowering.js';
const r: FtVectorIsaRequest = {
  contextId: 'vector',
  physicalQubits: 128,
  vectorRegisterBits: 1024,
  addressElementBits: 16,
  registerGrouping: 1,
  operations: [
    ...Array.from({ length: 65 }, (_, i) => ({
      id: 'm' + i,
      cycle: 0,
      opcode: 'measure' as const,
      qubits: [i],
      measurementBit: 100 + i,
    })),
    ...Array.from({ length: 64 }, (_, i) => ({
      id: 'x' + i,
      cycle: 1,
      opcode: 'x' as const,
      qubits: [i],
      condition: { bit: 100, value: 1 as const },
    })),
  ],
  maximumPacketsPerCycle: 3,
  maximumOperandLoadsPerCycle: 3,
  maximumReadoutBitsPerCycle: 65,
};
test('readout register limits and lane-index mapping remain explicit despite wider vector registers', () => {
  const a = lower(r);
  assert.equal(a.maxLanes, 64);
  assert.equal(a.scalarInstructions, 129);
  assert.equal(a.vectorPackets, 4);
  assert.deepEqual(
    a.packets.map((p) => p.laneCount),
    [32, 32, 1, 64],
  );
  assert.equal(a.packets[1]?.readoutMap[0]?.classicalBit, 132);
  assert.equal(a.meetsDeclaredCapacity, true);
  assert.equal(lower({ ...r, maximumPacketsPerCycle: 2 }).meetsDeclaredCapacity, false);
});
test('causal feedforward and exclusive physical qubits cannot be hidden by packing', () => {
  assert.throws(
    () =>
      lower({
        ...r,
        operations: [...r.operations, { id: 'overlap', cycle: 1, opcode: 'h', qubits: [0] }],
      }),
    /Overlapping/,
  );
  assert.throws(
    () =>
      lower({
        ...r,
        operations: [
          ...r.operations,
          { id: 'early', cycle: 0, opcode: 'x', qubits: [100], condition: { bit: 100, value: 1 } },
        ],
      }),
    /Noncausal/,
  );
  const a = lower({
    ...r,
    operations: [
      r.operations[0]!,
      { id: 'positive', cycle: 2, opcode: 'x', qubits: [0], condition: { bit: 100, value: 1 } },
      { id: 'negative', cycle: 2, opcode: 'x', qubits: [1], condition: { bit: 100, value: 0 } },
    ],
  });
  assert.equal(a.cycles[1]?.vectorPackets, 2);
});
