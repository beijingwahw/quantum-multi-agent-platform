import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crossBackendConsensus as consensus } from '../src/core/qpu/cross-backend-consensus.js';
import {
  assignmentObjectiveDigest,
  type AssignmentProblem,
} from '../src/core/quantum-optimizer.js';
const p: AssignmentProblem = {
  taskIds: ['t', 'u'],
  agentIds: ['a', 'b'],
  weights: [
    [10, 1],
    [10, 0],
  ],
  ineligible: [
    [false, false],
    [false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 20,
  penaltyCapacity: 20,
};
const digest = assignmentObjectiveDigest(p, 'hardware-qubo');
const reports = [
  {
    backend: 'A',
    objectiveDigest: digest,
    samples: {
      spins: [
        [1, -1, -1, 1],
        [-1, 1, 1, -1],
        [-1, 1, -1, 1],
      ],
      occurrences: [3, 2, 5],
      energies: [],
      solver: 'x',
      realHardware: false,
    },
  },
  {
    backend: 'B',
    objectiveDigest: digest,
    samples: {
      spins: [[-1, 1, 1, -1]],
      occurrences: [4],
      energies: [],
      solver: 'y',
      realHardware: false,
    },
  },
];
test('matched consensus reports hard-optimum occurrence counts over all raw shots, not survivor or top-frequency denominators', () => {
  const r = consensus(p, reports, {
    hardQuality: { maxNodes: 100, maxWork: 10000, maximumWelfareGap: 0 },
  });
  assert.equal(r.hardQuality?.status, 'optimum-proved');
  assert.equal(r.hardQuality?.fusedGuaranteedTargetOccurrences, 3);
  assert.equal(r.hardQuality?.fusedPossibleTargetOccurrences, 3);
  assert.equal(r.hardQuality?.fusedTotalOccurrences, 14);
  const relaxed = consensus(p, reports, {
    hardQuality: { maxNodes: 100, maxWork: 10000, maximumWelfareGap: 1 },
  });
  assert.equal(relaxed.hardQuality?.fusedGuaranteedTargetOccurrences, 9);
});
test('exhausted reference reports guaranteed and possible target populations separately', () => {
  const r = consensus(p, reports, {
    hardQuality: { maxNodes: 1, maxWork: 1, maximumWelfareGap: 0 },
  });
  assert.equal(r.hardQuality?.status, 'bounded');
  assert.equal(r.hardQuality?.fusedGuaranteedTargetOccurrences, 0);
  assert.equal(r.hardQuality?.fusedPossibleTargetOccurrences, 3);
  assert.throws(
    () =>
      consensus(p, [{ backend: 'A', samples: reports[0]!.samples }], {
        hardQuality: { maxNodes: 1, maxWork: 1, maximumWelfareGap: 0 },
      }),
    /missing objective digest/,
  );
});

test('absolute hard-target identity is invariant to proof effort but binds the exact tolerance', () => {
  const a = consensus(p, reports, {
    hardQuality: { maxNodes: 100, maxWork: 10000, maximumWelfareGap: 0 },
  }).hardQuality!;
  const b = consensus(p, reports, {
    hardQuality: { maxNodes: 1, maxWork: 1, maximumWelfareGap: 0 },
  }).hardQuality!;
  const c = consensus(p, reports, {
    hardQuality: { maxNodes: 100, maxWork: 10000, maximumWelfareGap: 1 },
  }).hardQuality!;
  assert.match(a.targetDigest, /^[a-f0-9]{64}$/);
  assert.equal(a.targetDigest, b.targetDigest);
  assert.notEqual(a.targetDigest, c.targetDigest);
});
