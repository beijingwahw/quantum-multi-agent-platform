import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { evaluateAssignmentPenaltyEnvelope } from '../src/research/assignment-penalty-envelope.js';
import { certifyAssignmentIsingSeparation } from '../src/research/assignment-ising-separation.js';
import { calibrateAssignmentDyadicPenaltyFrontier } from '../src/research/assignment-dyadic-penalty.js';
import { prepareCertifiedQpuPenaltyAdmission } from '../src/core/qpu/certified-penalty-admission.js';
const p: AssignmentProblem = {
  taskIds: ['0', '1', '2'],
  agentIds: ['a', 'b', 'c', 'd'],
  weights: [
    [1, 2, 3, 4],
    [2, 3, 4, 1],
    [3, 4, 1, 2],
  ],
  ineligible: Array.from({ length: 3 }, () => [false, false, false, false]),
  couplings: new Map(),
  penaltyOneHot: 20,
  penaltyCapacity: 20,
};
const policy = {
  additiveTolerance: 0,
  maxIntegerPenalty: 32,
  maxStates: 4096,
  maxCompiledVerifications: 4,
};
test('exact envelope and actual Ising state censuses cooperate before complete enumeration, throwing no partial certificate', () => {
  for (const call of [
    (checkpoint: () => void) => evaluateAssignmentPenaltyEnvelope(p, 4096, checkpoint),
    (checkpoint: () => void) => certifyAssignmentIsingSeparation(p, policy, checkpoint),
  ]) {
    let checks = 0;
    const cancel = new Error('cancel at deterministic checkpoint');
    assert.throws(
      () =>
        call(() => {
          if (++checks === 3) throw cancel;
        }),
      (e) => e === cancel,
    );
    assert.equal(checks, 3);
  }
});
test('actual host admission uses intermediate deadline checkpoints and configured stricter Ising state cap', () => {
  let calls = 0;
  assert.throws(
    () => prepareCertifiedQpuPenaltyAdmission(p, policy, 10, () => (++calls < 5 ? 0 : 11)),
    /timed out/,
  );
  assert.equal(calls, 5);
  assert.throws(
    () =>
      calibrateAssignmentDyadicPenaltyFrontier(p, {
        ...policy,
        maxStates: 65537,
        requireRoundedIsingProof: true,
      }),
    /Invalid bounded/,
  );
});

test('checkpoint hooks cannot mutate the declared exact proof snapshot', () => {
  const input = structuredClone(p);
  const baseline = evaluateAssignmentPenaltyEnvelope(p, 4096);
  const candidate = evaluateAssignmentPenaltyEnvelope(input, 4096, () => {
    input.weights[0]![0] = 999;
  });
  assert.deepEqual(candidate, baseline);
});
