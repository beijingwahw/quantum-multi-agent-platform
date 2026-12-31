import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MinorEmbeddedDWaveBackend,
  type MinorEmbeddedDWaveConfig,
} from '../src/core/qpu/minor-embedded-dwave-backend.js';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
const topology = {
  solverName: 'Advantage_fixture',
  graphId: 'minor-g',
  numVariables: 8,
  orderedQubits: [7, 2, 3],
  orderedCouplers: [
    [7, 2],
    [2, 3],
  ] as const,
};
const active = Buffer.alloc(12);
[7, 2, 3].forEach((v, i) => active.writeInt32LE(v, i * 4));
const energies = Buffer.alloc(16);
energies.writeDoubleLE(-1, 0);
energies.writeDoubleLE(1, 8);
const counts = Buffer.alloc(8);
counts.writeInt32LE(4, 0);
counts.writeInt32LE(6, 4);
const answer = {
  format: 'qp',
  num_variables: 8,
  active_variables: active.toString('base64'),
  energies: energies.toString('base64'),
  solutions: Buffer.from([0x20, 0xa0]).toString('base64'),
  num_occurrences: counts.toString('base64'),
};
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 1]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 10,
  penaltyCapacity: 10,
};
const config: MinorEmbeddedDWaveConfig = {
  token: 'synthetic',
  topology,
  chains: [[7, 2], [3]],
  chainPenalties: [1000, 0],
  maxPhysicalQubits: 3,
  programmingRange: {
    graphId: 'minor-g',
    linearRange: [-2, 2],
    couplingRange: [-2, 1],
    couplingSum: { kind: 'per-qubit', range: [-2, 2] },
    maxDownscaleExponent: 20,
  },
  fetch: async (_input, init) => {
    assert.ok(typeof init?.body === 'string');
    const body = JSON.parse(init.body) as Array<{
      params: { auto_scale: boolean };
      data: { quad: string };
    }>;
    assert.equal(body[0]!.params.auto_scale, false);
    const quad = Buffer.from(body[0]!.data.quad, 'base64');
    assert.ok(quad.readDoubleLE(0) < 0 && quad.readDoubleLE(0) >= -2);
    return new Response(
      JSON.stringify([
        {
          id: 'ours',
          type: 'ising',
          status: 'COMPLETED',
          solver: { name: topology.solverName, version: { graph_id: topology.graphId } },
          answer,
        },
      ]),
    );
  },
};
test('actual assignment solve on a checked minor embedding retains rejected chain reads in the denominator', async () => {
  const b = new MinorEmbeddedDWaveBackend(config);
  const r = await solveAssignmentOnBackend(p, b, { numReads: 10 });
  assert.deepEqual(r.assignment, [0]);
  assert.equal(r.totalReads, 10);
  assert.equal(r.invalidSamples, 6);
  assert.equal(r.sampleFrequency, 0.4);
  assert.equal(r.embeddingEvidence?.brokenChainOccurrences, 6);
  assert.equal(r.embeddingEvidence?.physicalQubits, 3);
  assert.ok(r.programmingEvidence!.downscaleExponent > 0);
  assert.equal(r.realHardware, false);
  assert.equal(r.executionOrigin, 'injected-transport');
});
test('bad chain strength fails before transport and mismatched broken-count evidence cannot pass the solver', async () => {
  let sent = 0;
  const b = new MinorEmbeddedDWaveBackend({
    ...config,
    chainPenalties: [0, 0],
    fetch: async () => {
      sent++;
      throw new Error('unexpected');
    },
  });
  await assert.rejects(solveAssignmentOnBackend(p, b), /strictly above/);
  assert.equal(sent, 0);
  const malformed = {
    name: 'bad',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async () => ({
      spins: [[-1, 1], []],
      energies: [0, NaN],
      occurrences: [4, 6],
      solver: 'bad',
      realHardware: false,
      embeddingEvidence: {
        modelDigest: 'a'.repeat(64),
        physicalQubits: 3,
        brokenChainOccurrences: 1,
      },
    }),
  };
  await assert.rejects(solveAssignmentOnBackend(p, malformed), /miscounted/);
});

import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeTask, makeAgent } from './helpers/fixtures.js';
test('scheduler reports embedding and programming provenance without hiding broken chain counts', async () => {
  const scheduler = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    scheduler.registerAgent(makeAgent('a', ['js']));
    scheduler.registerAgent(makeAgent('b', ['js']));
    scheduler.submitTask(makeTask('task', 'js'));
    const report = await scheduler.scheduleBatchQuantumQpu(new MinorEmbeddedDWaveBackend(config), {
      numReads: 10,
    });
    assert.equal(report.assigned, 1);
    assert.equal(report.validMass, 0.4);
    assert.equal(report.executionEvidence?.embeddingEvidence?.brokenChainOccurrences, 6);
    assert.ok(report.executionEvidence?.programmingEvidence?.downscaleExponent);
    assert.equal(report.executionEvidence?.executionOrigin, 'injected-transport');
  } finally {
    scheduler.shutdown();
  }
});
