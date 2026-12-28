import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  exactSmallAssignment,
  compareExactAssignmentWitness,
} from '../src/research/exact-assignment-reference.js';
import { hungarianAssignment } from '../src/core/classical-baselines.js';

describe('Independent exact binary64 scheduling reference', () => {
  const unrestricted = Array.from({ length: 3 }, () => [false, false, false]);

  it('exposes a genuine tiny objective gap lost by floating Hungarian cancellation', () => {
    const weights = [
      [-1e-100, 1, 1e-100],
      [0, 0, -2],
      [1e-100, 1e-100, -1],
    ];
    const float = hungarianAssignment(weights, unrestricted);
    const result = compareExactAssignmentWitness(weights, unrestricted, float);
    assert.deepEqual(result.reference.assignment, [2, 0, 1]);
    assert.equal(result.relation, 'suboptimal');
    assert.ok(BigInt(result.exactGap!.numerator) > 0n);
    assert.equal(result.exactGap!.exponent2, -1074);
  });

  it('represents subnormal, normal and extreme finite sums without overflow', () => {
    const tiny = exactSmallAssignment([[Number.MIN_VALUE]], [[false]]);
    assert.deepEqual(tiny.objective, { numerator: '1', exponent2: -1074 });
    const one = exactSmallAssignment([[1]], [[false]]);
    assert.equal(BigInt(one.objective!.numerator), 1n << 1074n);
    const extreme = exactSmallAssignment(
      [
        [Number.MAX_VALUE, 0],
        [0, Number.MAX_VALUE],
      ],
      [
        [false, false],
        [false, false],
      ],
    );
    assert.equal(extreme.status, 'optimal');
    assert.deepEqual(extreme.assignment, [0, 1]);
    assert.ok(BigInt(extreme.objective!.numerator) > BigInt(one.objective!.numerator));
  });

  it('matches enumeration for signed integer masks', () => {
    const permutations = [
      [0, 1, 2],
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0],
    ];
    const weights = [
      [-8, 5, 0],
      [-1, 3, -7],
      [2, -3, 2],
    ];
    for (let bits = 0; bits < 512; bits++) {
      const mask = Array.from({ length: 3 }, (_, i) =>
        Array.from({ length: 3 }, (_, j) => (bits & (1 << (i * 3 + j))) !== 0),
      );
      const feasible = permutations.filter((a) => a.every((x, i) => !mask[i]![x]));
      const expected = Math.max(
        ...feasible.map((a) => a.reduce((s, x, i) => s + weights[i]![x]!, 0)),
      );
      const r = exactSmallAssignment(weights, mask);
      if (!feasible.length) assert.equal(r.status, 'infeasible');
      else {
        assert.equal(r.status, 'optimal');
        assert.equal(BigInt(r.objective!.numerator), BigInt(expected) << 1074n);
        assert.ok(feasible.some((a) => a.every((x, i) => x === r.assignment![i])));
      }
    }
  });

  it('reports exhaustion and infeasibility separately and rejects invalid witnesses', () => {
    const weights = [
      [3, 1],
      [1, 3],
    ];
    const mask = [
      [false, false],
      [false, false],
    ];
    const limited = compareExactAssignmentWitness(weights, mask, [0, 1], 1);
    assert.equal(limited.relation, 'unproven');
    assert.equal(limited.reference.status, 'budget-exhausted');
    assert.equal(limited.exactGap, null);
    assert.equal(compareExactAssignmentWitness(weights, mask, [0, 1]).relation, 'matches-optimum');
    assert.equal(compareExactAssignmentWitness(weights, mask, [0, 0]).relation, 'invalid-witness');
    assert.equal(
      compareExactAssignmentWitness(weights, mask, [0, NaN]).relation,
      'invalid-witness',
    );
    const sparseWitness = new Array<number>(2);
    sparseWitness[1] = 1;
    assert.equal(
      compareExactAssignmentWitness(weights, mask, sparseWitness).relation,
      'invalid-witness',
    );
    assert.equal(
      exactSmallAssignment(weights, [
        [false, true],
        [false, true],
      ]).status,
      'infeasible',
    );
    assert.equal(
      exactSmallAssignment([Array(21).fill(0) as number[]], [Array(21).fill(false) as boolean[]])
        .status,
      'budget-exhausted',
    );
    assert.throws(() => exactSmallAssignment([[Infinity]], [[false]]));
    assert.throws(() => exactSmallAssignment(weights, mask, -1));
  });
});
