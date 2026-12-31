import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeGraphEdgeBellRouting,
  verifyGraphEdgeBellRoutingWitness,
} from '../src/research/graph-edge-bell-routing.js';
const base = {
  adjacency: ['0011', '0011', '1100', '1100'],
  modules: ['a', 'b'],
  placement: [0, 0, 1, 1],
  links: [{ left: 0, right: 1, initialPairs: 0, pairsPerRound: 1, startupRounds: 0 }],
  deadlineRounds: 2,
  maxPathsPerDemand: 128,
  maxSearchNodes: 10000,
};
test('pure graph cut rank one does not prove edgewise generation needs only one pair', () => {
  const r = optimizeGraphEdgeBellRouting(base);
  assert.equal(r.status, 'proven-edgewise-optimal');
  assert.equal(r.fundamentalCutLowerBound, 1);
  assert.equal(r.minimumGenerationRounds, 4);
  assert.equal(r.incumbent!.elementaryPairs, 4);
  assert.equal(r.meetsGenerationDeadline, false);
});
test('exact path choice can use alternate relays to meet the generation budget', () => {
  const r = optimizeGraphEdgeBellRouting({
    adjacency: ['0011', '0011', '1100', '1100'],
    modules: ['a', 'b', 'relay'],
    placement: [0, 0, 1, 1],
    links: [
      { left: 0, right: 1, initialPairs: 0, pairsPerRound: 1, startupRounds: 0 },
      { left: 0, right: 2, initialPairs: 0, pairsPerRound: 1, startupRounds: 0 },
      { left: 2, right: 1, initialPairs: 0, pairsPerRound: 1, startupRounds: 0 },
    ],
    deadlineRounds: 2,
    maxPathsPerDemand: 128,
    maxSearchNodes: 10000,
  });
  assert.equal(r.status, 'proven-edgewise-optimal');
  assert.equal(r.minimumGenerationRounds, 2);
  assert.equal(r.meetsGenerationDeadline, true);
  assert.deepEqual(
    r.incumbent!.linkLoads.map((l) => l.load),
    [2, 2, 2],
  );
});
test('disconnected and rate-zero inventory failures are protocol scoped, bounded search retains no optimum', () => {
  const no = optimizeGraphEdgeBellRouting({ ...base, links: [] });
  assert.equal(no.status, 'edgewise-protocol-infeasible');
  const initial = optimizeGraphEdgeBellRouting({
    ...base,
    links: [{ left: 0, right: 1, initialPairs: 1, pairsPerRound: 0, startupRounds: 0 }],
  });
  assert.equal(initial.cutStatus, 'passes-necessary-cuts');
  assert.equal(initial.status, 'edgewise-protocol-infeasible');
  const bounded = optimizeGraphEdgeBellRouting({ ...base, maxSearchNodes: 1 });
  assert.equal(bounded.status, 'budget-exceeded');
  assert.equal(bounded.minimumGenerationRounds, null);
});

test('independent witness replay rejects missing demands, mismatched edges and fraudulent generation totals', () => {
  const r = optimizeGraphEdgeBellRouting(base),
    w = r.incumbent!;
  assert.doesNotThrow(() => verifyGraphEdgeBellRoutingWitness(base, w));
  assert.throws(
    () => verifyGraphEdgeBellRoutingWitness(base, { ...w, generationRounds: 1 }),
    /cost mismatch/,
  );
  assert.throws(
    () => verifyGraphEdgeBellRoutingWitness(base, { ...w, routes: w.routes.slice(1) }),
    /Incomplete/,
  );
  assert.throws(
    () =>
      verifyGraphEdgeBellRoutingWitness(base, {
        ...w,
        linkLoads: [{ ...w.linkLoads[0]!, generated: 0 }],
      }),
    /ledger mismatch/,
  );
});
