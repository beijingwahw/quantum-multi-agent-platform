import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  optimizeBoundedMappingMerge,
  optimizeBoundedLoopMappings,
} from '../src/research/bounded-multi-mapping.js';
import {
  verifyBoundedMappingMerge,
  verifyBoundedLoopMappings,
} from '../src/research/bounded-multi-mapping-replay.js';
const r = {
  qubits: 4,
  edges: [
    [0, 1],
    [1, 2],
    [2, 3],
  ] as const,
  incoming: [
    { id: 'a', layout: [0, 1, 2, 3], weight: 3 },
    { id: 'b', layout: [3, 2, 1, 0], weight: 2 },
  ],
  candidates: [
    { id: 'id', layout: [0, 1, 2, 3] },
    { id: 'rev', layout: [3, 2, 1, 0] },
  ],
  budget: 1,
};
test('independent physical-token shortest path and exact subset census verify bounded branch merge', () => {
  const p = optimizeBoundedMappingMerge(r);
  assert.equal(verifyBoundedMappingMerge(r, p, 10000).status, 'verified-optimal-bounded-mapping');
  assert.equal(
    verifyBoundedMappingMerge(r, p, 1).status,
    'independent-bounded-mapping-replay-work-withheld',
  );
  if (p.status !== 'optimal-in-declared-candidates') return;
  const q = {
    ...p,
    repairs: p.repairs.map((x, i) => (i === 1 ? { ...x, swaps: x.swaps.slice(1) } : x)),
  };
  assert.equal(verifyBoundedMappingMerge(r, q, 10000).status, 'proof-mismatch');
  const disconnected = {
    ...r,
    edges: [
      [0, 1],
      [2, 3],
    ] as const,
  };
  assert.equal(
    verifyBoundedMappingMerge(disconnected, optimizeBoundedMappingMerge(disconnected), 10000)
      .status,
    'verified-infeasible-bounded-mapping',
  );
});
test('every zero-weight loop backedge remains required and independently replayed', () => {
  const q = {
    qubits: 2,
    edges: [[0, 1]] as const,
    incoming: [{ id: 'entry', layout: [0, 1], weight: 1, maxRepairSwaps: 0 }],
    candidates: [
      {
        id: 'A',
        layout: [0, 1],
        backedges: [{ id: 'outA', layout: [1, 0], weight: 1, maxRepairSwaps: 0 }],
      },
      {
        id: 'B',
        layout: [1, 0],
        backedges: [{ id: 'outB', layout: [0, 1], weight: 0, maxRepairSwaps: 0 }],
      },
    ],
    budget: 2,
  };
  const p = optimizeBoundedLoopMappings(q);
  assert.equal(verifyBoundedLoopMappings(q, p, 1000).status, 'verified-optimal-bounded-mapping');
  assert.equal(
    verifyBoundedLoopMappings(
      { ...q, budget: 1 },
      optimizeBoundedLoopMappings({ ...q, budget: 1 }),
      1000,
    ).status,
    'verified-infeasible-bounded-mapping',
  );
  if (p.status !== 'optimal-in-declared-candidates') return;
  assert.equal(
    verifyBoundedLoopMappings(q, { ...p, backedges: p.backedges.slice(0, 1) }, 1000).status,
    'proof-mismatch',
  );
});
