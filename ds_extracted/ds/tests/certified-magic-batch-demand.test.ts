import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepareCertifiedMagicBatchDemand } from '../src/research/certified-magic-batch-demand.js';
import type { CertifiedMagicRotationLoweringRequest } from '../src/research/certified-magic-rotation-lowering.js';
const r: CertifiedMagicRotationLoweringRequest = {
  logicalQubits: 2,
  operations: [
    { id: 'a', gate: 't', qubits: [0] },
    { id: 'b', gate: 't', qubits: [1] },
  ],
  supply: {
    contextId: 'shared-demand',
    factories: 2,
    factoryPeriodCycles: 3,
    measurementCycles: 1,
    maxExactTransitions: 100,
  },
  maxRationalBits: 256,
  maxWorkPerCheck: 10000,
  maxTotalWork: 1000000,
};
test('common symbolic batch demand preserves start-cycle deadlines and exact demand IDs across supply identity prefixes', () => {
  const outputs = ['certified-batch:', 'certified-rm-batch:', 'certified-confident-rm:'].map(
    (prefix) => prepareCertifiedMagicBatchDemand(r, 1000000, 2000000, prefix),
  );
  for (const p of outputs) {
    assert.equal(p.status, 'prepared');
    if (p.status !== 'prepared') throw new Error('Expected prepared');
    assert.deepEqual(p.boundMagicDemandIds, ['a', 'b']);
    assert.deepEqual(
      p.demands.map((d) => ({
        release: d.releaseTick,
        deadline: d.deadlineTick,
        states: d.states,
      })),
      [{ release: 0, deadline: 0, states: 2 }],
    );
  }
  assert.equal(
    prepareCertifiedMagicBatchDemand(r, 1000000, 1, 'test:').status,
    'work-budget-exhausted',
  );
  const no = prepareCertifiedMagicBatchDemand(
    {
      ...r,
      cancelInverseCommutingRotations: true,
      operations: [
        { id: 'a', gate: 't', qubits: [0] },
        { id: 'b', gate: 'tdg', qubits: [0] },
      ],
    },
    1000000,
    2000000,
    'test:',
  );
  assert.equal(no.status, 'no-magic-demand');
});
