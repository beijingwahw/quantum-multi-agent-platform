import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compareFtVectorSyndromeCodesign,
  type FtVectorSyndromeCodesignRequest,
} from '../src/research/ft-vector-syndrome-codesign.js';
const r: FtVectorSyndromeCodesignRequest = {
  lowering: {
    contextId: 'lane-codesign',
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
  maximumLayoutWords: 1,
  maximumWords: 2,
  maxStates: 1000,
  maxWork: 10000,
};
test('actual two-design vector syndrome layout comparison prefers smaller XOR group count at equal memory words', () => {
  const e = compareFtVectorSyndromeCodesign(r);
  assert.equal(e.status, 'selected-declared-design');
  assert.deepEqual(
    e.certificate?.designs.map((d) => [d.id, d.words, d.xorGroups]),
    [
      ['original', 1, 2],
      ['lane-aligned', 1, 1],
    ],
  );
  assert.equal(e.certificate?.selected?.id, 'lane-aligned');
  assert.equal(e.certificate?.empiricalHardwareClaimAllowed, false);
  assert.equal(
    compareFtVectorSyndromeCodesign({ ...r, maxWork: 1 }).status,
    'layout-budget-exhausted',
  );
});
