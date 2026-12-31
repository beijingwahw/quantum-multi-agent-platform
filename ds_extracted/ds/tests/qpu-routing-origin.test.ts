import assert from 'node:assert/strict';
import { test } from 'node:test';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import type { QuantumBackend } from '../src/core/qpu/quantum-backend.js';
test('classical routing cannot be reported as the requested real QPU', async () => {
  const scheduler = new QuantumScheduler({
    scheduling: { autoSchedule: false, quantumAlgorithm: 'quantum-qaoa' },
  });
  try {
    scheduler.registerAgent({
      id: 'a',
      name: 'a',
      type: 'developer',
      capabilities: ['js'],
      state: 'idle',
      load: 0,
      position: { x: 0, y: 0, z: 0 },
      quantumEntanglement: [],
      lastHeartbeat: new Date(),
    });
    scheduler.submitTask({
      name: 'T',
      type: 'batch',
      priority: 'high',
      requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
      dependencies: [],
      estimatedDuration: 100,
      actualDuration: 0,
      status: 'pending',
    });
    const backend: QuantumBackend = {
      name: 'declared-real',
      realHardware: true,
      isAvailable: () => true,
      solveIsing: () => Promise.reject(new Error('real backend must not be called')),
    };
    const report = await scheduler.scheduleBatchQuantumQpu(backend, {
      routing: { nisq: { maxQubits: 0 }, ft: { pPhys: 0.02 } },
    });
    assert.equal(report.assigned, 1);
    assert.deepEqual(report.executionEvidence, {
      requestedBackend: 'declared-real',
      executedBackend: 'local-subspace',
      declaredRealHardware: false,
      executionOrigin: 'local-simulated',
      solver: 'local-subspace',
      readoutEvidence: {
        totalReads: 128,
        selectedOccurrences: 128,
        invalidSamples: 0,
        analyticBornProbability: 1,
      },
      executionTier: 'classical',
    });
    const reasoning = scheduler.getSchedulingHistory().at(-1)!.reasoning;
    assert.match(reasoning, /local-subspace/);
    assert.doesNotMatch(reasoning, /real QPU|declared-real/);
  } finally {
    scheduler.shutdown();
  }
});

test('a backend cannot promote hybrid or injected execution origin into real hardware evidence', async () => {
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    s.registerAgent({
      id: 'a',
      name: 'a',
      type: 'developer',
      capabilities: ['js'],
      state: 'idle',
      load: 0,
      position: { x: 0, y: 0, z: 0 },
      quantumEntanglement: [],
      lastHeartbeat: new Date(),
    });
    const task = s.submitTask({
      name: 'T',
      type: 'batch',
      priority: 'high',
      requirements: [{ type: 'capability', name: 'js', value: null, weight: 1 }],
      dependencies: [],
      estimatedDuration: 100,
      actualDuration: 0,
      status: 'pending',
    });
    const forged: QuantumBackend = {
      name: 'forged',
      realHardware: true,
      isAvailable: () => true,
      solveIsing: async () => ({
        spins: [[-1]],
        energies: [0],
        occurrences: [1],
        solver: 'fake',
        realHardware: true,
        executionOrigin: 'remote-hybrid-unattributed',
      }),
    };
    await assert.rejects(s.scheduleBatchQuantumQpu(forged), /provenance contradicts/);
    assert.equal(task.status, 'pending');
  } finally {
    s.shutdown();
  }
});
