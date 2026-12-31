import { test } from 'node:test';
import assert from 'node:assert/strict';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import type {
  QuantumBackend,
  QpuSampleSet,
  QpuSolveOptions,
} from '../src/core/qpu/quantum-backend.js';
const make = (): AssignmentProblem => ({
  taskIds: ['t'],
  agentIds: ['a', 'b'],
  weights: [[2, 1]],
  ineligible: [[false, false]],
  couplings: new Map(),
  penaltyOneHot: 5,
  penaltyCapacity: 5,
});
const samples = (spins: number[][], occurrences: number[]): QpuSampleSet => ({
  spins,
  occurrences,
  energies: [],
  realHardware: false,
  solver: 'fixture',
  executionOrigin: 'injected-transport',
});
const mock = (call: QuantumBackend['solveIsing']): QuantumBackend => ({
  name: 'fixture',
  realHardware: false,
  isAvailable: () => true,
  solveIsing: call,
});
test('delayed QPU evidence is ranked against the originally submitted objective and eligibility', async () => {
  const p = make();
  let resolve!: (value: QpuSampleSet) => void;
  const b = mock(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const result = solveAssignmentOnBackend(p, b);
  p.weights[0]![0] = 0;
  p.weights[0]![1] = 100;
  p.ineligible[0]![0] = true;
  p.taskIds[0] = 'other';
  resolve(
    samples(
      [
        [-1, 1],
        [1, -1],
      ],
      [1, 10],
    ),
  );
  const actual = await result;
  assert.deepEqual(actual.assignment, [0]);
  assert.equal(actual.invalidSamples, 0);
  assert.equal(actual.welfare, 2);
  assert.deepEqual(actual.optimality, { achieved: 2, optimal: 2, ratio: 1 });
});
test('pending QPU configuration and declared backend identity are stable during a delayed solve', async () => {
  const p = make(),
    options: QpuSolveOptions = { numReads: 2, timeoutMs: 100 };
  let release!: () => void;
  let observed: number | undefined;
  const b = mock(async (_h, _j, _n, o) => {
    await new Promise<void>((r) => {
      release = r;
    });
    observed = o?.numReads;
    return samples([[-1, 1]], [2]);
  });
  const result = solveAssignmentOnBackend(p, b, options);
  options.numReads = 99;
  (b as { name: string }).name = 'mutated';
  release();
  const actual = await result;
  assert.equal(observed, 2);
  assert.equal(actual.backend, 'fixture');
});
test('nonzero welfare difference cannot be treated as a frequency tie solely due to rounding epsilon', async () => {
  const p = make();
  p.weights = [[1, 1 + Number.EPSILON]];
  const r = await solveAssignmentOnBackend(
    p,
    mock(() =>
      Promise.resolve(
        samples(
          [
            [-1, 1],
            [1, -1],
          ],
          [100, 1],
        ),
      ),
    ),
  );
  assert.deepEqual(r.assignment, [1]);
  assert.equal(r.welfare, 1 + Number.EPSILON);
});

test('exact binary64 coefficient sum resolves cancellation-hidden welfare order and binds the small reference', async () => {
  const p: AssignmentProblem = {
    taskIds: ['t1', 't2'],
    agentIds: ['a', 'b'],
    weights: [
      [1e16, 1e16],
      [0, 1],
    ],
    ineligible: [
      [false, false],
      [false, false],
    ],
    couplings: new Map(),
    penaltyOneHot: 5,
    penaltyCapacity: 5,
  };
  const r = await solveAssignmentOnBackend(
    p,
    mock(() =>
      Promise.resolve(
        samples(
          [
            [1, -1, -1, 1],
            [-1, 1, 1, -1],
          ],
          [100, 1],
        ),
      ),
    ),
  );
  assert.deepEqual(r.assignment, [0, 1]);
  assert.equal(r.sampleFrequency, 1 / 101);
  assert.equal(r.welfareEvidence?.units, r.welfareEvidence?.exactSmallOptimumUnits);
  assert.ok(r.objectiveDigest);
  assert.equal(r.optimality?.ratio, 1);
});

test('scheduler QPU report retains the frozen objective and exact welfare reference independently of backend origin', async () => {
  const { QuantumScheduler } = await import('../src/core/quantum-scheduler.js');
  const { makeAgent, makeTask } = await import('./helpers/fixtures.js');
  const s = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    s.registerAgent(makeAgent('a', ['js']));
    s.registerAgent(makeAgent('b', ['js']));
    s.submitTask(makeTask('one', 'js'));
    const r = await s.scheduleBatchQuantumQpu(mock(() => Promise.resolve(samples([[-1, 1]], [1]))));
    assert.equal(r.assigned, 1);
    assert.match(r.qpuObjectiveEvidence?.objectiveDigest ?? '', /^[0-9a-f]{64}$/);
    assert.equal(r.qpuObjectiveEvidence?.referenceStatus, 'exact-small');
    assert.ok(
      BigInt(r.qpuObjectiveEvidence.units) <=
        BigInt(r.qpuObjectiveEvidence.exactSmallOptimumUnits!),
    );
    assert.equal(r.executionEvidence?.executionOrigin, 'injected-transport');
  } finally {
    s.shutdown();
  }
});

test('single backend and cross-backend consensus share exact objective ordering and deterministic final ties', async () => {
  const { crossBackendConsensus } = await import('../src/core/qpu/cross-backend-consensus.js');
  const p = make();
  p.weights = [[1, 1 + Number.EPSILON]];
  const observed = samples(
    [
      [-1, 1],
      [1, -1],
    ],
    [100, 1],
  );
  const direct = await solveAssignmentOnBackend(
    p,
    mock(() => Promise.resolve(observed)),
  );
  const merged = crossBackendConsensus(p, [{ backend: 'fixture', samples: observed }]);
  assert.deepEqual(direct.assignment, merged.assignment);
  assert.equal(direct.welfareEvidence?.units, merged.exactWelfareUnits);
  assert.equal(direct.objectiveDigest, merged.objectiveDigest);
  p.weights = [[1, 1]];
  const tied = samples(
    [
      [1, -1],
      [-1, 1],
    ],
    [2, 2],
  );
  assert.deepEqual(
    (
      await solveAssignmentOnBackend(
        p,
        mock(() => Promise.resolve(tied)),
      )
    ).assignment,
    [0],
  );
  assert.deepEqual(
    crossBackendConsensus(p, [{ backend: 'fixture', samples: tied }]).assignment,
    [0],
  );
});
