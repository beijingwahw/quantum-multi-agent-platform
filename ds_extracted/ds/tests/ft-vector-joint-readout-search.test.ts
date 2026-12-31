import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeFtVectorJointReadout as joint,
  type FtVectorJointReadoutRequest,
} from '../src/research/ft-vector-joint-readout-search.js';
import { optimizeFtVectorReadoutSplitting } from '../src/research/ft-vector-readout-splitting.js';
import { optimizeFtVectorPacketOrder } from '../src/research/ft-vector-packet-order.js';
const r: FtVectorJointReadoutRequest = {
  maxSplitLanes: 4,
  maxSplitCandidates: 100,
  maxPacketsPerCycle: 4,
  maxJointCandidates: 100,
  maxReplayWork: 100000,
  controller: {
    lowering: {
      contextId: 'joint',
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
        { id: 'x', cycle: 1, opcode: 'x', qubits: [4], condition: { bit: 3, value: 1 } },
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
test('joint packet grouping and reordering meets a deadline neither isolated pass meets', () => {
  const s = optimizeFtVectorReadoutSplitting({
      controller: r.controller,
      maxSplitLanes: 4,
      maxCandidates: 100,
      maxReplayWork: 100000,
    }),
    o = optimizeFtVectorPacketOrder({
      controller: r.controller,
      maxPacketsPerCycle: 4,
      maxCandidates: 100,
      maxReplayWork: 100000,
    }),
    j = joint(r);
  assert.equal(s.selected.admitted, false);
  assert.equal(o.selected.admitted, false);
  assert.equal(j.selected?.admitted, true);
  assert.equal(j.selected?.maximumLatenessTicks, '0');
  assert.equal(j.selected?.packetCount, 3);
  assert.equal(j.selectedWitness?.[0]?.readoutMap[0]?.classicalBit, 3);
  assert.equal(j.visited, j.permutationCandidates);
});
test('joint budget and infeasible capacity cannot silently imply an optimum', () => {
  assert.throws(() => joint({ ...r, maxJointCandidates: 1 }), /candidates|budget/);
  const a = joint({
    ...r,
    controller: {
      ...r.controller,
      lowering: { ...r.controller.lowering, maximumPacketsPerCycle: 0 },
    },
  });
  assert.equal(a.status, 'no-capacity-admitted-grouping');
  assert.equal(a.selected, null);
});
