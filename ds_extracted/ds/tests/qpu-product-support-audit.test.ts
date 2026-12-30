import assert from 'node:assert/strict';
import test from 'node:test';
import { solveAssignmentOnBackend } from '../src/core/qpu/solve.js';
import { LocalQuantumBackend, type QuantumBackend } from '../src/core/qpu/quantum-backend.js';
import {
  prepareProductSupportAudit,
  auditObservedProductSupport,
} from '../src/core/qpu/product-support-audit.js';
import type { AssignmentProblem } from '../src/core/quantum-optimizer.js';
import { QuantumScheduler } from '../src/core/quantum-scheduler.js';
import { makeAgent, makeTask } from './helpers/fixtures.js';
const problem: AssignmentProblem = {
  taskIds: ['t0', 't1'],
  agentIds: ['a0', 'a1', 'a2'],
  weights: [
    [3, 2, 1],
    [1, 3, 2],
  ],
  ineligible: [
    [false, false, false],
    [false, false, false],
  ],
  couplings: new Map(),
  penaltyOneHot: 10,
  penaltyCapacity: 10,
};
const options = { firstTaskIds: ['t0'], rowLimit: 2, columnLimit: 2, maxNodes: 100 };
function spins(assignment: readonly number[]) {
  return assignment.flatMap((a) => [0, 1, 2].map((x) => (x === a ? -1 : 1)));
}
function backend(): QuantumBackend {
  return {
    name: 'injected-correlated',
    realHardware: false,
    isAvailable: () => true,
    solveIsing: async (_h, _j, n, opts) => {
      assert.equal(n, 6);
      assert.equal(opts?.productSupportAudit, undefined);
      return {
        spins: [spins([0, 1]), spins([1, 2]), spins([2, 0]), []],
        energies: [-1, -1, -1, 0],
        occurrences: [3, 3, 3, 1],
        solver: 'fixture',
        realHardware: false,
        executionOrigin: 'injected-transport',
      };
    },
  };
}
test('actual solve bridge audits valid joint counts while retaining invalid raw denominator and unchanged assignment', async () => {
  const audited = await solveAssignmentOnBackend(problem, backend(), {
    numReads: 10,
    productSupportAudit: options,
  });
  const legacy = await solveAssignmentOnBackend(problem, backend(), { numReads: 10 });
  assert.deepEqual(audited.assignment, legacy.assignment);
  assert.equal(audited.invalidSamples, 1);
  assert.equal(legacy.productSupportEvidence, undefined);
  const evidence = audited.productSupportEvidence;
  assert.equal(evidence?.status, 'available');
  if (evidence?.status !== 'available') assert.fail('missing product support');
  assert.equal(evidence.totalReads, 10);
  assert.equal(evidence.validReads, 9);
  assert.deepEqual(evidence.agentIds, problem.agentIds);
  assert.deepEqual(evidence.rawProductMassLower, { numerator: '6', denominator: '10' });
  assert.deepEqual(evidence.rawProductMassUpper, { numerator: '6', denominator: '10' });
  assert.equal(evidence.certificate.referenceInfidelity, null);
  assert.deepEqual(evidence.certificate.arbitrary.mass, { numerator: '9', denominator: '9' });
});

test('local simulator selected-count summary is not expanded into a fabricated joint histogram', async () => {
  const result = await solveAssignmentOnBackend(problem, new LocalQuantumBackend(), {
    numReads: 4,
    productSupportAudit: options,
  });
  assert.equal(result.productSupportEvidence?.status, 'unavailable-local-histogram');
  assert.equal(result.productSupportEvidence?.totalReads, 4);
});

test('invalid partition is rejected before backend dispatch; excessive cardinality withholds rather than truncates', async () => {
  let calls = 0;
  const engine = {
    ...backend(),
    solveIsing: async () => {
      calls++;
      throw new Error('unexpected');
    },
  };
  await assert.rejects(
    solveAssignmentOnBackend(problem, engine, {
      productSupportAudit: { ...options, firstTaskIds: ['absent'] },
    }),
    /outside/,
  );
  assert.equal(calls, 0);
  const prepared = prepareProductSupportAudit(
    problem.taskIds,
    Array.from({ length: 66 }, (_, i) => String(i)),
    options,
  );
  const evidence = auditObservedProductSupport(
    prepared,
    Array.from({ length: 65 }, (_, i) => ({ assignment: [i, i + 1], occurrences: 1 })),
    65,
    0,
  );
  assert.equal(evidence.status, 'unavailable-cardinality-cap');
  assert.equal(evidence.validReads, 65);
  assert.throws(
    () => auditObservedProductSupport(prepared, [{ assignment: [0, 0], occurrences: 1 }], 1, 0),
    /index map/,
  );
});

test('scheduler batch execution report carries the optional local-only readout audit', async () => {
  const scheduler = new QuantumScheduler({ scheduling: { autoSchedule: false } });
  try {
    for (const id of ['a0', 'a1', 'a2']) scheduler.registerAgent(makeAgent(id, ['js']));
    const t0 = scheduler.submitTask(makeTask('first', 'js', 'high'));
    scheduler.submitTask(makeTask('second', 'js', 'medium'));
    const report = await scheduler.scheduleBatchQuantumQpu(backend(), {
      numReads: 10,
      productSupportAudit: { ...options, firstTaskIds: [t0.id] },
    });
    assert.equal(report.assigned, 2);
    assert.equal(report.executionEvidence?.productSupportEvidence?.status, 'available');
    assert.deepEqual(scheduler.checkInvariants(), []);
  } finally {
    scheduler.shutdown();
  }
});

test('actual backend product audit conditionally certifies the complete fixed universe without renormalizing invalid reads', async () => {
  const engine: QuantumBackend = {
    ...backend(),
    solveIsing: async (_h, _j, _n, o) => {
      assert.equal(o?.productSupportAudit, undefined);
      return {
        spins: [spins([0, 1]), spins([1, 2]), spins([2, 0]), []],
        energies: [],
        occurrences: [300, 300, 300, 100],
        solver: 'iid-fixture',
        realHardware: false,
      };
    },
  };
  const iidConfidence = {
    assumptions: 'iid-raw-shots-fixed-declared-assignment-universe' as const,
    radius: { numerator: '1', denominator: '10' },
    failureTarget: { numerator: '1', denominator: '100' },
  };
  const result = await solveAssignmentOnBackend(problem, engine, {
    numReads: 1000,
    productSupportAudit: { ...options, iidConfidence },
  });
  const evidence = result.productSupportEvidence;
  assert.equal(evidence?.status, 'available');
  if (evidence?.status !== 'available') assert.fail('missing product support');
  assert.equal(evidence.uniformConfidence?.status, 'uniform-product-support-confidence-certified');
  assert.deepEqual(evidence.uniformConfidence?.interval, {
    lower: { numerator: '1', denominator: '2' },
    upper: { numerator: '7', denominator: '10' },
  });
  assert.equal(evidence.validReads, 900);
  assert.equal(evidence.totalReads, 1000);
  let calls = 0;
  const blocked = {
    ...engine,
    solveIsing: async () => {
      calls++;
      throw new Error('unexpected');
    },
  };
  await assert.rejects(
    solveAssignmentOnBackend(problem, blocked, {
      productSupportAudit: {
        ...options,
        iidConfidence: { ...iidConfidence, radius: { numerator: '0', denominator: '1' } },
      },
    }),
    /Invalid declared IID/,
  );
  assert.equal(calls, 0);
});
