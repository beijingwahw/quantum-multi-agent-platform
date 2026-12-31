import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateFtVectorControllerSchedule as evaluate,
  type FtVectorControllerRequest,
} from '../src/research/ft-vector-controller-schedule.js';
const base: FtVectorControllerRequest = {
  lowering: {
    contextId: 'controller',
    physicalQubits: 64,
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
      { id: 'correct', cycle: 1, opcode: 'x', qubits: [0], condition: { bit: 0, value: 1 } },
    ],
    maximumPacketsPerCycle: 32,
    maximumOperandLoadsPerCycle: 32,
    maximumReadoutBitsPerCycle: 32,
  },
  firstCycleStartTick: 10,
  cyclePeriodTicks: 50,
  issueLeadTicks: 20,
  packetIssueTicks: 1,
  operandVectorLoadTicks: 1,
  setVectorLengthTicks: 1,
  measurementLatencyTicks: 2,
  unpackPerReadoutBitTicks: 1,
  decodePerPacketTicks: 3,
};
test('readout and decoder queue explicitly delay conditional host issue, with capacity and timing separated', () => {
  const a = evaluate(base);
  assert.equal(a.admitted, true);
  assert.equal(a.packetTrace[0]?.readoutReadyTick, '47');
  assert.equal(a.packetTrace[1]?.conditionReadyTick, '47');
  assert.equal(a.packetTrace[1]?.hostStartTick, '47');
  const b = evaluate({ ...base, cyclePeriodTicks: 20 });
  assert.equal(b.meetsDeclaredCapacity, true);
  assert.equal(b.meetsDeclaredTiming, false);
  assert.equal(b.cycleTrace[1]?.actualLaunchTick, '50');
  assert.equal(b.maximumLatenessTicks, '20');
});
test('scalar profile can violate first-cycle issue budget while vector packets retain the same declared operations', () => {
  const a = evaluate(base),
    b = evaluate({ ...base, lowering: { ...base.lowering, vectorRegisterBits: 16 } });
  assert.equal(a.scalarOperationCount, b.scalarOperationCount);
  assert.equal(a.packetCount, 2);
  assert.equal(b.packetCount, 33);
  assert.equal(b.cycleTrace[0]?.meetsDeadline, false);
  assert.equal(b.hardwareAdvantageClaimAllowed, false);
});

test('matched independently verified alternative packetizations expose distinct timing costs', async () => {
  const { lowerFtVectorIsa } = await import('../src/research/ft-vector-isa-lowering.js');
  const p = lowerFtVectorIsa(base.lowering).packets,
    m = p[0]!;
  const split = [
    ...Array.from({ length: 2 }, (_, i) => ({
      ...m,
      laneCount: 16,
      operationIds: m.operationIds.slice(i * 16, (i + 1) * 16),
      operandVectors: m.operandVectors.map((v) => v.slice(i * 16, (i + 1) * 16)),
      readoutMap: m.readoutMap.slice(i * 16, (i + 1) * 16).map((v, lane) => ({ ...v, lane })),
    })),
    p[1]!,
  ];
  const common = { ...base, firstCycleStartTick: 3, issueLeadTicks: 3 };
  const a = evaluate(common),
    b = evaluate({ ...common, packetWitness: split });
  assert.equal(a.cycleTrace[0]?.actualLaunchTick, '3');
  assert.equal(b.cycleTrace[0]?.actualLaunchTick, '5');
  assert.equal(b.minimumWithinFixedGroups, false);
  assert.notEqual(a.witnessDigest, b.witnessDigest);
});
