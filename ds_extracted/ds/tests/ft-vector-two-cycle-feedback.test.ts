import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeFtVectorTwoCycleFeedback as fit,
  type FtVectorTwoCycleFeedbackRequest,
} from '../src/research/ft-vector-two-cycle-feedback.js';
const r: FtVectorTwoCycleFeedbackRequest = {
  maxStates: 10000,
  maxWork: 100000,
  controller: {
    lowering: {
      contextId: 'two-cycle',
      physicalQubits: 128,
      vectorRegisterBits: 512,
      addressElementBits: 16,
      registerGrouping: 1,
      operations: [
        ...Array.from({ length: 32 }, (_, i) => ({
          id: 'm' + i,
          cycle: 0,
          opcode: 'measure' as const,
          qubits: [i],
          measurementBit: i,
        })),
        { id: 'x', cycle: 1, opcode: 'x', qubits: [32], condition: { bit: 31, value: 1 } },
      ],
      maximumPacketsPerCycle: 32,
      maximumOperandLoadsPerCycle: 32,
      maximumReadoutBitsPerCycle: 32,
    },
    firstCycleStartTick: 20,
    cyclePeriodTicks: 15,
    issueLeadTicks: 20,
    packetIssueTicks: 1,
    operandVectorLoadTicks: 1,
    setVectorLengthTicks: 0,
    measurementLatencyTicks: 0,
    unpackPerReadoutBitTicks: 2,
    decodePerPacketTicks: 1,
  },
};
test('polynomial feedback packing replays a 32-lane critical readout and proves minimum packet count', () => {
  const a = fit(r);
  assert.equal(a.baseline.admitted, false);
  assert.equal(a.status, 'minimum-on-time-packets-proved');
  assert.equal(a.minimumPackets, 3);
  assert.equal(a.selectedWitness?.[0]?.readoutMap[0]?.classicalBit, 31);
  assert.equal(a.selectedTimeline?.admitted, true);
});
test('host and readout bounds reject impossible schedules, and unsupported costs fail closed', () => {
  const a = fit({
    ...r,
    controller: { ...r.controller, firstCycleStartTick: 2, issueLeadTicks: 2 },
  });
  assert.equal(a.status, 'no-on-time-plan-in-restricted-model');
  assert.equal(a.minimumPackets, null);
  assert.throws(
    () => fit({ ...r, controller: { ...r.controller, setVectorLengthTicks: 1 } }),
    /Unsupported/,
  );
});

test('exact independent small packet permutation and partition timing census', () => {
  for (let trial = 0; trial < 30; trial++) {
    const n = 2 + (trial % 4),
      maxLanes = 1 + (trial % 3),
      first = 2 + (trial % 10),
      period = 4 + (trial % 13),
      lead = 2 + (trial % 9),
      issue = 1 + (trial % 2),
      load = trial % 3,
      unpack = trial % 3,
      decode = trial % 4,
      critical = trial % n,
      limit = 1 + (trial % 5);
    const c = {
      ...r.controller,
      firstCycleStartTick: first,
      cyclePeriodTicks: period,
      issueLeadTicks: lead,
      packetIssueTicks: issue,
      operandVectorLoadTicks: load,
      unpackPerReadoutBitTicks: unpack,
      decodePerPacketTicks: decode,
      lowering: {
        ...r.controller.lowering,
        vectorRegisterBits: 16 * maxLanes,
        maximumPacketsPerCycle: limit,
        operations: [
          ...Array.from({ length: n }, (_, i) => ({
            id: 'm' + i,
            cycle: 0,
            opcode: 'measure' as const,
            qubits: [i],
            measurementBit: i,
          })),
          {
            id: 'x',
            cycle: 1,
            opcode: 'x' as const,
            qubits: [n],
            condition: { bit: critical, value: 1 as const },
          },
        ],
      },
    };
    let optimum = Infinity;
    const order: number[] = [],
      used = new Set<number>();
    function parts(i: number, sizes: number[]) {
      if (i === n) {
        if (sizes.length > limit) return;
        const host = Math.max(0, first - lead) + sizes.length * (issue + load);
        if (host > first) return;
        let reader = first,
          decoder = 0,
          start = 0,
          criticalReady = Infinity;
        for (const size of sizes) {
          reader += size * unpack;
          decoder = Math.max(decoder, reader) + decode;
          if (order.slice(start, start + size).includes(critical)) criticalReady = decoder;
          start += size;
        }
        if (Math.max(host, first + period - lead, criticalReady) + issue + load <= first + period)
          optimum = Math.min(optimum, sizes.length + 1);
        return;
      }
      for (let k = 1; k <= maxLanes && i + k <= n; k++) parts(i + k, [...sizes, k]);
    }
    function permute() {
      if (order.length === n) {
        parts(0, []);
        return;
      }
      for (let i = 0; i < n; i++)
        if (!used.has(i)) {
          used.add(i);
          order.push(i);
          permute();
          order.pop();
          used.delete(i);
        }
    }
    permute();
    assert.equal(
      fit({ ...r, controller: c }).minimumPackets,
      optimum === Infinity ? null : optimum,
      'trial ' + trial,
    );
  }
});
