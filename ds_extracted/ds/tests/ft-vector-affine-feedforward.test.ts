import assert from 'node:assert/strict';
import test from 'node:test';
import {
  lowerFtVectorIsaWithAffineFeedforward as lower,
  type FtVectorAffineRequest,
} from '../src/research/ft-vector-isa-lowering.js';
const base: FtVectorAffineRequest = {
  contextId: 'affine-vector',
  physicalQubits: 8,
  vectorRegisterBits: 64,
  addressElementBits: 8,
  registerGrouping: 1,
  maximumPacketsPerCycle: 4,
  maximumOperandLoadsPerCycle: 4,
  maximumReadoutBitsPerCycle: 8,
  affineSchedule: { xorStartsPerCycle: 1, xorLatency: 1, maxNodes: 100 },
  operations: [
    { id: 'm0', cycle: 0, opcode: 'measure', qubits: [0], measurementBit: 0 },
    { id: 'm1', cycle: 0, opcode: 'measure', qubits: [1], measurementBit: 1 },
    {
      id: 'x0',
      cycle: 2,
      opcode: 'x',
      qubits: [2],
      affineCondition: { expression: { constant: 0, bits: ['b:0', 'b:1'] }, value: 1 },
    },
    {
      id: 'x1',
      cycle: 2,
      opcode: 'x',
      qubits: [3],
      affineCondition: { expression: { constant: 1, bits: ['b:1', 'b:0'] }, value: 0 },
    },
  ],
};
test('actual vector lowering shares verified causal derived parity and packs matching condition polarity', () => {
  const result = lower(base);
  assert.equal(result.status, 'lowered');
  assert.equal(result.classicalSchedule?.xorOperationCount, 1);
  assert.deepEqual(result.derivedBitMap, [{ id: '$xor:0', classicalBit: 2, readyCycle: 2 }]);
  assert.deepEqual(
    result.vector?.packets.map((p) => p.laneCount),
    [2, 2],
  );
  assert.deepEqual(result.vector?.packets[1]?.condition, { bit: 2, value: 1 });
  assert.equal(result.meetsDeclaredCapacity, true);
});
test('affine parity cannot be used on the raw measurement ready cycle if the computed XOR is not ready', () => {
  const result = lower({
    ...base,
    operations: base.operations.map((op) => (op.opcode === 'x' ? { ...op, cycle: 1 } : op)),
  });
  assert.equal(result.status, 'classical-deadline-missed');
  assert.equal(result.vector, null);
  assert.equal(result.meetsDeclaredCapacity, false);
});
test('constant conditions and single raw aliases preserve exact source population and condition semantics', () => {
  const result = lower({
    ...base,
    operations: [
      base.operations[0]!,
      {
        id: 'skip',
        cycle: 1,
        opcode: 'x',
        qubits: [1],
        affineCondition: { expression: { constant: 0, bits: [] }, value: 1 },
      },
      {
        id: 'always',
        cycle: 1,
        opcode: 'x',
        qubits: [2],
        affineCondition: { expression: { constant: 1, bits: [] }, value: 1 },
      },
      {
        id: 'raw',
        cycle: 1,
        opcode: 'x',
        qubits: [3],
        affineCondition: { expression: { constant: 1, bits: ['b:0'] }, value: 0 },
      },
    ],
  });
  assert.equal(result.status, 'lowered');
  assert.deepEqual(result.constantSkippedOperationIds, ['skip']);
  assert.equal(result.classicalSchedule?.xorOperationCount, 0);
  assert.equal(result.vector?.scalarInstructions, 3);
  assert.deepEqual(result.vector?.packets.find((p) => p.operationIds.includes('raw'))?.condition, {
    bit: 0,
    value: 1,
  });
  assert.equal(
    result.vector?.packets.find((p) => p.operationIds.includes('always'))?.condition,
    null,
  );
});
test('unknown raw bits, legacy plus affine condition, and source aliases fail closed', () => {
  const op = base.operations[2]!;
  assert.throws(
    () =>
      lower({
        ...base,
        operations: [
          ...base.operations.slice(0, 2),
          { ...op, affineCondition: { expression: { constant: 0, bits: ['b:99'] }, value: 1 } },
        ],
      }),
    /Unknown/,
  );
  assert.throws(
    () =>
      lower({
        ...base,
        operations: [...base.operations.slice(0, 2), { ...op, condition: { bit: 0, value: 1 } }],
      }),
    /mixed affine/,
  );
  assert.throws(() => lower({ ...base, operations: [...base.operations, op] }), /Invalid vector/);
});
