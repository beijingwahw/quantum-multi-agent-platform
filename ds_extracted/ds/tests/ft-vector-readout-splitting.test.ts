import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeFtVectorReadoutSplitting as optimize,
  type FtVectorReadoutSplitRequest,
} from '../src/research/ft-vector-readout-splitting.js';
const r: FtVectorReadoutSplitRequest = {
  maxSplitLanes: 4,
  maxCandidates: 100,
  maxReplayWork: 10000,
  controller: {
    lowering: {
      contextId: 'split',
      physicalQubits: 8,
      vectorRegisterBits: 64,
      addressElementBits: 16,
      registerGrouping: 1,
      operations: [
        ...Array.from({ length: 4 }, (_, i) => ({
          id: 'm' + i,
          cycle: 0,
          opcode: 'measure' as const,
          qubits: [i],
          measurementBit: i,
        })),
        { id: 'x', cycle: 1, opcode: 'x', qubits: [4], condition: { bit: 0, value: 1 } },
      ],
      maximumPacketsPerCycle: 4,
      maximumOperandLoadsPerCycle: 4,
      maximumReadoutBitsPerCycle: 4,
    },
    firstCycleStartTick: 4,
    cyclePeriodTicks: 9,
    issueLeadTicks: 10,
    packetIssueTicks: 1,
    operandVectorLoadTicks: 1,
    setVectorLengthTicks: 0,
    measurementLatencyTicks: 0,
    unpackPerReadoutBitTicks: 2,
    decodePerPacketTicks: 1,
  },
};
test('splitting a critical readout increases packet count but satisfies the declared feedback deadline', () => {
  const a = optimize(r);
  assert.equal(a.candidates, 8);
  assert.equal(a.baseline.admitted, false);
  assert.equal(a.selected.admitted, true);
  assert.equal(a.selected.packetCount, 3);
  assert.equal(a.selected.maximumLatenessTicks, '0');
  assert.equal(a.selectedWitness[0]?.readoutMap[0]?.classicalBit, 0);
});
test('readout splitting respects controller capacity and explicit exhaustive budgets', () => {
  const a = optimize({
    ...r,
    controller: {
      ...r.controller,
      lowering: { ...r.controller.lowering, maximumPacketsPerCycle: 1 },
    },
  });
  assert.equal(a.capacityAdmitted, 1);
  assert.equal(a.selected.packetCount, 2);
  assert.equal(a.selected.admitted, false);
  assert.throws(() => optimize({ ...r, maxCandidates: 1 }), /candidate/);
});
