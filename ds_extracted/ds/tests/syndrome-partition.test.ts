import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  planSyndromeExtraction,
  validateSyndromePartition,
} from '../src/research/syndrome-partition.js';
import type { SyndromeCheck } from '../src/research/syndrome-partition.js';

function graphChecks(n: number, edges: ReadonlyArray<readonly [number, number]>): SyndromeCheck[] {
  // One module per edge; extra distinct module per vertex covers isolated checks.
  const modules = Array.from({ length: n }, (_, i) => [edges.length + i]);
  edges.forEach(([a, b], q) => {
    modules[a]!.push(q);
    modules[b]!.push(q);
  });
  return modules.map((support, i) => ({ id: `check-${i}`, phase: 'X', modules: support }));
}

describe('Static syndrome-extraction partition', () => {
  it('separates X/Z and certifies a lower-bound-saturating schedule', () => {
    const checks: SyndromeCheck[] = [
      { id: 'a', phase: 'X', modules: [0, 1] },
      { id: 'b', phase: 'X', modules: [1, 2] },
      { id: 'c', phase: 'X', modules: [2, 3] },
      { id: 'z', phase: 'Z', modules: [1, 2] },
    ];
    const r = planSyndromeExtraction(4, checks);
    assert.equal(r.totalGroups, 3);
    assert.deepEqual(
      r.phases.map((p) => [p.lowerBound, p.upperBound, p.optimality]),
      [
        [2, 2, 'proven-optimal'],
        [1, 1, 'proven-optimal'],
      ],
    );
    assert.equal(
      validateSyndromePartition(
        4,
        checks,
        r.phases.flatMap((p) => p.groups),
      ).valid,
      true,
    );
    assert.deepEqual(planSyndromeExtraction(4, [...checks].reverse()), r);
  });

  it('certifies odd cycle lower bound above maximum module degree', () => {
    const edges: Array<[number, number]> = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 0],
    ];
    const r = planSyndromeExtraction(10, graphChecks(5, edges), 0);
    assert.equal(r.phases[0]!.lowerBound, 3);
    assert.equal(r.phases[0]!.upperBound, 3);
    assert.equal(r.phases[0]!.optimality, 'proven-optimal');
  });

  it('does not pretend a bounded-out search is an optimum proof', () => {
    const edges: Array<[number, number]> = [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 2],
      [1, 3],
      [2, 3],
    ];
    const checks = graphChecks(4, edges);
    const unproven = planSyndromeExtraction(10, checks, 1).phases[0]!;
    assert.equal(unproven.lowerBound, 3);
    assert.equal(unproven.upperBound, 4);
    assert.equal(unproven.optimality, 'feasible-unproven');
    const exact = planSyndromeExtraction(10, checks, 100).phases[0]!;
    assert.equal(exact.lowerBound, 4);
    assert.equal(exact.upperBound, 4);
    assert.equal(exact.optimality, 'proven-optimal');
  });

  it('checks all four-vertex conflict graphs against independent exhaustive coloring', () => {
    const pairs: Array<[number, number]> = [
      [0, 1],
      [0, 2],
      [0, 3],
      [1, 2],
      [1, 3],
      [2, 3],
    ];
    for (let mask = 0; mask < 64; mask++) {
      const edges = pairs.filter((_, i) => (mask & (1 << i)) !== 0);
      let optimum = 4;
      for (let k = 1; k <= 4; k++) {
        let found = false;
        for (let x = 0; x < k ** 4; x++) {
          const colors = Array.from({ length: 4 }, (_, i) => Math.floor(x / k ** i) % k);
          if (edges.every(([a, b]) => colors[a] !== colors[b])) {
            found = true;
            break;
          }
        }
        if (found) {
          optimum = k;
          break;
        }
      }
      const r = planSyndromeExtraction(edges.length + 4, graphChecks(4, edges)).phases[0]!;
      assert.equal(r.optimality, 'proven-optimal');
      assert.equal(r.lowerBound, optimum);
      assert.equal(r.upperBound, optimum);
    }
  });

  it('rejects malformed support, duplicates, unknown and overlapping witness groups', () => {
    const checks: SyndromeCheck[] = [
      { id: 'a', phase: 'X', modules: [0, 1] },
      { id: 'b', phase: 'X', modules: [1, 2] },
      { id: 'z', phase: 'Z', modules: [0] },
    ];
    const certificate = validateSyndromePartition(3, checks, [
      { phase: 'X', checkIds: ['a', 'b', 'unknown', 'a', 'z'] },
    ]);
    assert.equal(certificate.valid, false);
    for (const prefix of ['shared-module:', 'unknown-check:', 'duplicate-check:', 'wrong-phase:']) {
      assert.ok(certificate.reasons.some((r) => r.startsWith(prefix)));
    }
    assert.equal(validateSyndromePartition(3, checks, []).reasons.length, 3);
    assert.ok(
      validateSyndromePartition(3, checks, [
        { phase: 'X', checkIds: ['a'] },
        { phase: 'Z', checkIds: ['z'] },
        { phase: 'X', checkIds: ['b'] },
      ]).reasons.includes('phase-order'),
    );
    assert.throws(() => planSyndromeExtraction(3, [{ id: 'a', phase: 'X', modules: [1, 1] }]));
    assert.throws(() => planSyndromeExtraction(3, [{ id: 'a', phase: 'X', modules: [3] }]));
    assert.throws(() => planSyndromeExtraction(3, [checks[0]!, checks[0]!]));
    assert.throws(() => planSyndromeExtraction(3, checks, -1));
  });
});
