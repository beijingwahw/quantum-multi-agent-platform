import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeFtVectorLaneAlignment,
  type FtVectorLaneAlignmentRequest,
} from '../src/research/ft-vector-lane-alignment.js';
import { verifyFtVectorIsaWitness } from '../src/research/ft-vector-isa-witness.js';
const r: FtVectorLaneAlignmentRequest = {
  lowering: {
    contextId: 'lane-alignment',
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
};
test('maximize stable check lanes without changing actual quantum measurement or classical readout identities', () => {
  const e = optimizeFtVectorLaneAlignment(r);
  assert.equal(e.status, 'certified-maximum');
  assert.ok(e.certificate);
  assert.equal(e.certificate.baselineAligned, 0);
  assert.equal(e.certificate.maximumAligned, 3);
  const p = e.certificate.witness.find((x) => x.cycle === 1)!;
  assert.deepEqual(p.operationIds, ['e', 'f', 'd']);
  assert.deepEqual(
    p.readoutMap.map((x) => x.classicalBit),
    [4, 5, 3],
  );
  assert.equal(verifyFtVectorIsaWitness(r.lowering, e.certificate.witness).exactSourceReplay, true);
  assert.throws(
    () => optimizeFtVectorLaneAlignment({ ...r, identities: r.identities.slice(1) }),
    /Incomplete/,
  );
});
