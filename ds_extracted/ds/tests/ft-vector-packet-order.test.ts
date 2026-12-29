import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeFtVectorPacketOrder as optimize,
  type FtVectorPacketOrderRequest,
} from '../src/research/ft-vector-packet-order.js';
import { verifyFtVectorIsaWitness } from '../src/research/ft-vector-isa-witness.js';
const r: FtVectorPacketOrderRequest = {
  maxCandidates: 100,
  maxPacketsPerCycle: 4,
  maxReplayWork: 10000,
  controller: {
    lowering: {
      contextId: 'order',
      physicalQubits: 4,
      vectorRegisterBits: 16,
      addressElementBits: 16,
      registerGrouping: 1,
      operations: [
        { id: 'irrelevant', cycle: 0, opcode: 'measure', qubits: [0], measurementBit: 0 },
        { id: 'critical', cycle: 0, opcode: 'measure', qubits: [1], measurementBit: 1 },
        { id: 'feed', cycle: 1, opcode: 'x', qubits: [2], condition: { bit: 1, value: 1 } },
      ],
      maximumPacketsPerCycle: 2,
      maximumOperandLoadsPerCycle: 2,
      maximumReadoutBitsPerCycle: 2,
    },
    firstCycleStartTick: 5,
    cyclePeriodTicks: 12,
    issueLeadTicks: 5,
    packetIssueTicks: 1,
    operandVectorLoadTicks: 1,
    setVectorLengthTicks: 0,
    measurementLatencyTicks: 0,
    unpackPerReadoutBitTicks: 1,
    decodePerPacketTicks: 8,
  },
};
test('critical readout packet ordering closes a feedforward deadline without changing gates or packet counts', () => {
  const a = optimize(r);
  assert.equal(a.candidates, 2);
  assert.equal(a.baseline.admitted, false);
  assert.equal(a.selected.admitted, true);
  assert.equal(a.baseline.maximumLatenessTicks, '7');
  assert.equal(a.selected.maximumLatenessTicks, '0');
  assert.deepEqual(a.bestWitness[0]?.operationIds, ['critical']);
  assert.equal(
    verifyFtVectorIsaWitness(r.controller.lowering, a.bestWitness).exactSourceReplay,
    true,
  );
});
test('incomplete permutation budget never claims a fixed-group optimum', () => {
  assert.throws(() => optimize({ ...r, maxCandidates: 1 }), /candidate/);
  assert.throws(() => optimize({ ...r, maxPacketsPerCycle: 1 }), /width/);
  assert.throws(() => optimize({ ...r, maxReplayWork: 1 }), /work/);
});
