import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crossBackendConsensus } from '../src/core/qpu/cross-backend-consensus.js';
import { mitigateReadout } from '../src/core/qpu/readout-mitigation.js';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import type { QpuSampleSet, QuantumBackend } from '../src/core/qpu/quantum-backend.js';
const p: AssignmentProblem = {
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 1]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 10,
  penaltyCapacity: 10,
};
const samples: QpuSampleSet = {
  spins: [[-1, 1], []],
  energies: [0, NaN],
  occurrences: [4, 6],
  solver: 'fixture',
  realHardware: false,
  executionOrigin: 'injected-transport',
  embeddingEvidence: { modelDigest: 'a'.repeat(64), physicalQubits: 3, brokenChainOccurrences: 6 },
};
const backend = (s: QpuSampleSet): QuantumBackend => ({
  name: 'fixture',
  realHardware: s.realHardware,
  isAvailable: () => true,
  solveIsing: async () => s,
});
test('consensus preserves rejected physical-chain reads and provenance, logical bitflip mitigation refuses imputation', () => {
  const c = crossBackendConsensus(p, [{ backend: 'fixture', samples }]);
  assert.equal(c.totalOccurrences, 10);
  assert.equal(c.fusedFrequency, 0.4);
  assert.equal(c.perBackend[0]!.executionOrigin, 'injected-transport');
  assert.equal(c.perBackend[0]!.declaredRealHardware, false);
  assert.equal(c.perBackend[0]!.invalidOccurrences, 6);
  assert.throws(() => mitigateReadout(p, samples, 0.1), /cannot impute rejected physical chain/);
});
test('all statistical consumers reject forged execution or embedding metadata', async () => {
  const wrong = {
    ...samples,
    embeddingEvidence: { ...samples.embeddingEvidence!, brokenChainOccurrences: 1 },
  };
  const forged = { ...samples, realHardware: true };
  for (const s of [wrong, forged]) {
    assert.throws(
      () => crossBackendConsensus(p, [{ backend: 'fixture', samples: s }]),
      /miscounted|contradicts/,
    );
    assert.throws(() => mitigateReadout(p, s, 0.1), /miscounted|contradicts/);
    await assert.rejects(solveAssignmentOnBackend(p, backend(s)), /miscounted|contradicts/);
  }
});
