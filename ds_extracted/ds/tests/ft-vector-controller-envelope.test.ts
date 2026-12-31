import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateFtVectorControllerEnvelope as envelope,
  type FtVectorControllerEnvelopeRequest,
} from '../src/research/ft-vector-controller-envelope.js';
import { evaluateFtVectorControllerSchedule } from '../src/research/ft-vector-controller-schedule.js';
const r: FtVectorControllerEnvelopeRequest = {
  fixed: {
    lowering: {
      contextId: 'box',
      physicalQubits: 4,
      vectorRegisterBits: 64,
      addressElementBits: 16,
      registerGrouping: 1,
      operations: [
        { id: 'm', cycle: 0, opcode: 'measure', qubits: [0], measurementBit: 0 },
        { id: 'x', cycle: 1, opcode: 'x', qubits: [0], condition: { bit: 0, value: 1 } },
      ],
      maximumPacketsPerCycle: 1,
      maximumOperandLoadsPerCycle: 1,
      maximumReadoutBitsPerCycle: 1,
    },
    firstCycleStartTick: 5,
    cyclePeriodTicks: 10,
    issueLeadTicks: 10,
  },
  costs: {
    packetIssueTicks: { lower: 1, upper: 2 },
    operandVectorLoadTicks: { lower: 0, upper: 2 },
    setVectorLengthTicks: { lower: 0, upper: 2 },
    measurementLatencyTicks: { lower: 1, upper: 6 },
    unpackPerReadoutBitTicks: { lower: 1, upper: 3 },
    decodePerPacketTicks: { lower: 1, upper: 7 },
  },
};
test('fixed packet max-plus endpoint envelope bounds all 64 service-time corners', () => {
  const a = envelope(r);
  assert.equal(a.status, 'conditional');
  const keys = Object.keys(r.costs) as Array<keyof typeof r.costs>;
  for (let mask = 0; mask < 64; mask++) {
    const costs = Object.fromEntries(
      keys.map((k, i) => [k, r.costs[k][(mask >> i) & 1 ? 'upper' : 'lower']]),
    ) as Record<(typeof keys)[number], number>;
    const x = evaluateFtVectorControllerSchedule({ ...r.fixed, ...costs });
    for (const [i, c] of x.cycleTrace.entries()) {
      const v = BigInt(c.actualLaunchTick),
        b = a.cycles[i]!.launchInterval;
      assert.ok(BigInt(b.lower) <= v && v <= BigInt(b.upper));
    }
  }
});
test('all-versus-none admission is reported without changing packet resources', () => {
  assert.equal(
    envelope({ ...r, fixed: { ...r.fixed, firstCycleStartTick: 20, cyclePeriodTicks: 50 } }).status,
    'all-admitted',
  );
  assert.equal(
    envelope({ ...r, fixed: { ...r.fixed, firstCycleStartTick: 0, cyclePeriodTicks: 1 } }).status,
    'none-admitted',
  );
});
