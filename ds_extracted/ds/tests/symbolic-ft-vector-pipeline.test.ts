import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compileSymbolicFtVectorPipeline as compile,
  type SymbolicFtVectorPipelineRequest,
} from '../src/research/symbolic-ft-vector-pipeline.js';
const zero = { constant: 0 as const, bits: [] };
const config = {
  contextId: 'frame-vector',
  microcyclesPerFrameCycle: 6,
  vectorRegisterBits: 128,
  addressElementBits: 8 as const,
  registerGrouping: 1 as const,
  maximumPacketsPerCycle: 10,
  maximumOperandLoadsPerCycle: 40,
  maximumReadoutBitsPerCycle: 4,
  affineSchedule: { xorStartsPerCycle: 1, xorLatency: 1, maxNodes: 20 },
};
const frame: SymbolicFtVectorPipelineRequest['frame'] = {
  qubits: 3,
  externalBits: [],
  maxParityWork: 1000,
  operations: [
    {
      id: 'a',
      kind: 'measure',
      cycle: 0,
      qubit: 0,
      basis: 'Z',
      rawBit: 'a.raw',
      logicalBit: 'a.logical',
      latency: 1,
    },
    {
      id: 'b',
      kind: 'measure',
      cycle: 0,
      qubit: 1,
      basis: 'Y',
      rawBit: 'b.raw',
      logicalBit: 'b.logical',
      latency: 1,
    },
    {
      id: 'track',
      kind: 'correction',
      cycle: 1,
      qubit: 2,
      x: { constant: 1, bits: ['a.logical', 'b.logical'] },
      z: zero,
    },
    { id: 'nonclifford', kind: 'gate', cycle: 1, gate: 't', qubits: [2] },
    {
      id: 'out',
      kind: 'measure',
      cycle: 2,
      qubit: 2,
      basis: 'X',
      rawBit: 'out.raw',
      logicalBit: 'out.logical',
      latency: 1,
    },
  ],
};
test('symbolic multi-bit Pauli frame materializes via actual measured-bit XOR before non-Clifford gate', () => {
  const result = compile({ ...config, frame });
  assert.equal(result.vector.status, 'lowered');
  assert.equal(result.vector.meetsDeclaredCapacity, true);
  assert.equal(result.semantic.physicalCorrections.length, 1);
  assert.equal(result.vector.classicalSchedule?.xorOperations.length, 1);
  assert.equal(result.vector.classicalSchedule?.xorOperations[0]?.readyCycle, 6);
  assert.equal(
    result.sourceMap.find((x) => x.sourceOperation === 'nonclifford')?.vectorOperationIds.length,
    2,
  );
  assert.equal(
    result.sourceMap.find((x) => x.sourceOperation === 'b')?.vectorOperationIds.length,
    3,
  );
  assert.equal(
    result.sourceMap.find((x) => x.sourceOperation === 'out')?.vectorOperationIds.length,
    2,
  );
  assert.deepEqual(result.logicalReadoutExpressions.at(-1), {
    logicalBit: 'out.logical',
    expression: { constant: 0, bits: ['b:2'] },
  });
  assert.equal(
    compile({ ...config, frame, affineSchedule: { ...config.affineSchedule, xorLatency: 2 } })
      .vector.status,
    'classical-deadline-missed',
  );
});
test('deferred corrected measurement and final frame aliases remain explicitly represented', () => {
  const reduced = { ...frame, operations: frame.operations.slice(0, 3) };
  const result = compile({ ...config, frame: reduced });
  assert.deepEqual(result.deferredFinalFrames, [
    { qubit: 2, x: { constant: 1, bits: ['b:0', 'b:1'] }, z: zero },
  ]);
  assert.equal(result.vector.classicalSchedule, null);
  assert.throws(() => compile({ ...config, microcyclesPerFrameCycle: 5, frame }), /template/);
  assert.throws(
    () =>
      compile({
        ...config,
        frame: { ...frame, externalBits: [{ id: 'external', readyCycle: 0 }] },
      }),
    /template/,
  );
});
