import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createStructuredLinkSmokeProblem,
  prepareStructuredLinkSmoke,
} from '../src/core/qpu/structured-link-smoke.js';
import { bruteForceOptimum, toIsing } from '../src/core/quantum-optimizer.js';
import type { DWaveStructuredTarget } from '../src/core/qpu/dwave-backend.js';
const target: DWaveStructuredTarget = {
  topology: {
    solverName: 'offline',
    graphId: 'test',
    numVariables: 4,
    orderedQubits: [3, 1, 0],
    orderedCouplers: [
      [3, 1],
      [1, 0],
    ],
  },
  logicalToPhysical: [3, 1],
};
test('distinct K2 link smoke encodes an actual assignment Hamiltonian, retaining explicit graph provenance', () => {
  const r = prepareStructuredLinkSmoke(target);
  assert.equal(r.problem.taskIds.length, 1);
  assert.equal(r.problem.agentIds.length, 2);
  const problem = createStructuredLinkSmokeProblem(),
    ising = toIsing(problem);
  assert.equal(ising.J.size, 1);
  assert.notEqual([...ising.J.values()][0], 0);
  assert.equal(bruteForceOptimum(problem).welfare, 0.75);
  assert.equal(r.wire.solver.version.graph_id, 'test');
  const values = Buffer.from(r.wire.data.quad, 'base64');
  assert.equal(values.length, 8);
  assert.equal(values.readDoubleLE(0), [...ising.J.values()][0]);
});
test('missing edge, duplicate and silently reused larger placement are hard refusals', () => {
  assert.throws(
    () => prepareStructuredLinkSmoke({ ...target, logicalToPhysical: [3, 0] }),
    /working graph/,
  );
  assert.throws(
    () => prepareStructuredLinkSmoke({ ...target, logicalToPhysical: [3, 3] }),
    /aliased/,
  );
  assert.throws(
    () => prepareStructuredLinkSmoke({ ...target, logicalToPhysical: [3, 1, 0] }),
    /logical model/,
  );
});
