import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  lowerFtVectorIsa,
  type FtVectorIsaRequest,
} from '../src/research/ft-vector-isa-lowering.js';
import { verifyFtVectorIsaWitness as verify } from '../src/research/ft-vector-isa-witness.js';
const r: FtVectorIsaRequest = {
  contextId: 'replay',
  physicalQubits: 8,
  vectorRegisterBits: 64,
  addressElementBits: 16,
  registerGrouping: 1,
  operations: [
    { id: 'm0', cycle: 0, opcode: 'measure', qubits: [0], measurementBit: 5 },
    { id: 'm1', cycle: 0, opcode: 'measure', qubits: [1], measurementBit: 7 },
    { id: 'g', cycle: 1, opcode: 'x', qubits: [0], condition: { bit: 5, value: 1 } },
  ],
  maximumPacketsPerCycle: 2,
  maximumOperandLoadsPerCycle: 2,
  maximumReadoutBitsPerCycle: 2,
};
test('independent replay admits a valid nonminimal alternative and reports the exact lower bound', () => {
  const p = lowerFtVectorIsa(r).packets;
  assert.equal(verify(r, p).minimumWithinFixedGroups, true);
  const m = p[0]!;
  const split = [
    ...m.operationIds.map((id, i) => ({
      ...m,
      laneCount: 1,
      operationIds: [id],
      operandVectors: m.operandVectors.map((a) => [a[i]!]),
      readoutMap: [{ lane: 0, classicalBit: m.readoutMap[i]!.classicalBit }],
    })),
    p[1]!,
  ];
  const x = verify(r, split);
  assert.equal(x.exactSourceReplay, true);
  assert.equal(x.minimumWithinFixedGroups, false);
  assert.equal(x.meetsDeclaredCapacity, true);
  assert.equal(verify({ ...r, maximumPacketsPerCycle: 1 }, split).meetsDeclaredCapacity, false);
});
test('corrupt measurement destinations, operand ordering or missing occurrences cannot pass replay', () => {
  const p = lowerFtVectorIsa(r).packets;
  assert.throws(
    () =>
      verify(r, [
        {
          ...p[0]!,
          readoutMap: [
            { lane: 0, classicalBit: 7 },
            { lane: 1, classicalBit: 5 },
          ],
        },
        p[1]!,
      ]),
    /readout/,
  );
  assert.throws(() => verify(r, [{ ...p[0]!, operandVectors: [[1, 0]] }, p[1]!]), /operand/);
  assert.throws(() => verify(r, p.slice(0, 1)), /Incomplete/);
});
