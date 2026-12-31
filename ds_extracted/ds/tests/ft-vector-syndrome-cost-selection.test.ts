import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  selectFtVectorSyndromeCost,
  type FtVectorSyndromeCostSelectionRequest,
} from '../src/research/ft-vector-syndrome-cost-selection.js';
const r: FtVectorSyndromeCostSelectionRequest = {
  lowering: {
    contextId: 'lane-cost',
    physicalQubits: 4,
    vectorRegisterBits: 32,
    addressElementBits: 8,
    registerGrouping: 1,
    maximumPacketsPerCycle: 4,
    maximumOperandLoadsPerCycle: 4,
    maximumReadoutBitsPerCycle: 4,
    operations: [
      { id: 'a', cycle: 0, opcode: 'measure', qubits: [0], measurementBit: 0 },
      { id: 'b', cycle: 0, opcode: 'measure', qubits: [1], measurementBit: 1 },
      { id: 'c', cycle: 0, opcode: 'measure', qubits: [2], measurementBit: 2 },
      { id: 'd', cycle: 1, opcode: 'measure', qubits: [0], measurementBit: 3 },
      { id: 'e', cycle: 1, opcode: 'measure', qubits: [1], measurementBit: 4 },
      { id: 'f', cycle: 1, opcode: 'measure', qubits: [2], measurementBit: 5 },
    ],
  },
  previousCycle: 0,
  currentCycle: 1,
  identities: [
    { operationId: 'a', checkId: 'A' },
    { operationId: 'b', checkId: 'B' },
    { operationId: 'c', checkId: 'C' },
    { operationId: 'd', checkId: 'C' },
    { operationId: 'e', checkId: 'A' },
    { operationId: 'f', checkId: 'B' },
  ],
  maximumWords: 2,
  maxStates: 1000,
  maxWork: 10000,
  ticks: { shift: 2, xor: 3, mask: 1, combine: 2, store: 5 },
  maximumSerialTicks: '9',
};
test('select only a verified finite layout design meeting the declared ALU budget', () => {
  const e = selectFtVectorSyndromeCost(r);
  assert.equal(e.status, 'selected-declared-design');
  assert.equal(e.certificate?.selected?.id, 'lane-aligned');
  assert.equal(e.certificate?.selected?.cost.groupedSerialTicks, '9');
  assert.ok(BigInt(e.certificate?.evaluated[0]?.cost.groupedSerialTicks ?? '0') > 9n);
  assert.equal(
    selectFtVectorSyndromeCost({ ...r, maximumSerialTicks: '8' }).status,
    'no-admitted-declared-design',
  );
  assert.equal(selectFtVectorSyndromeCost({ ...r, maxWork: 1 }).status, 'layout-budget-exhausted');
});
