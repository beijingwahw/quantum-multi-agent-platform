import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyNeutralAtom3dClearance as verify,
  type NeutralAtom3dClearanceRequest,
} from '../src/research/neutral-atom-3d-clearance.js';
const r: NeutralAtom3dClearanceRequest = {
  contextId: 'swap',
  coordinateUnit: 'declared-grid',
  tickUnit: 'declared-tick',
  minimumSeparation: 2,
  maximumSpeedUnitsPerTick: 4,
  maxWork: 10000,
  ticks: [0, 2],
  atoms: [
    {
      id: 'a',
      positions: [
        [-2, 0, 0],
        [2, 0, 0],
      ],
    },
    {
      id: 'b',
      positions: [
        [2, 0, 0],
        [-2, 0, 0],
      ],
    },
  ],
};
test('endpoint-only planar swap is unsafe, axial bypass is continuously separated', () => {
  const a = verify(r);
  assert.equal(a.geometryAdmitted, false);
  assert.deepEqual(a.minimumSquaredSeparation, { numerator: '0', denominator: '1' });
  assert.deepEqual(a.closestApproach?.tick, { numerator: '1', denominator: '1' });
  const b = verify({
    ...r,
    ticks: [0, 2, 4, 6],
    atoms: [
      {
        id: 'a',
        positions: [
          [-2, 0, 0],
          [-2, 0, 2],
          [2, 0, 2],
          [2, 0, 0],
        ],
      },
      {
        id: 'b',
        positions: [
          [2, 0, 0],
          [2, 0, -2],
          [-2, 0, -2],
          [-2, 0, 0],
        ],
      },
    ],
  });
  assert.equal(b.geometryAdmitted, true);
  assert.equal(b.coherenceOrTrapDynamicsProved, false);
});
test('exact interior rational minimum and independent velocity bound', () => {
  const a = verify({
    ...r,
    minimumSeparation: 1,
    maximumSpeedUnitsPerTick: 1,
    atoms: [
      {
        id: 'a',
        positions: [
          [0, 0, 0],
          [0, 0, 0],
        ],
      },
      {
        id: 'b',
        positions: [
          [2, 0, 0],
          [-1, 2, 0],
        ],
      },
    ],
  });
  assert.deepEqual(a.minimumSquaredSeparation, { numerator: '16', denominator: '13' });
  assert.deepEqual(a.closestApproach?.tick, { numerator: '12', denominator: '13' });
  assert.equal(a.collisionIntervals, 0);
  assert.equal(a.speedViolations, 1);
  assert.throws(() => verify({ ...r, maxWork: 2 }), /budget/);
});
test('stationary atoms at exact boundary and huge safe integer coordinates', () => {
  const q = Number.MAX_SAFE_INTEGER;
  const a = verify({
    ...r,
    atoms: [
      {
        id: 'a',
        positions: [
          [q, 0, 0],
          [q, 0, 0],
        ],
      },
      {
        id: 'b',
        positions: [
          [q - 2, 0, 0],
          [q - 2, 0, 0],
        ],
      },
    ],
  });
  assert.equal(a.geometryAdmitted, true);
  assert.deepEqual(a.minimumSquaredSeparation, { numerator: '4', denominator: '1' });
});

test('100 integer paths agree with an independent quadratic-threshold discriminant predicate', () => {
  for (let i = 0; i < 100; i++) {
    const point = (j: number): [number, number, number] =>
      [0, 1, 2].map((k) => ((i * 31 + j * 13 + k * 7 + i * j * (k + 1)) % 17) - 8) as [
        number,
        number,
        number,
      ];
    const a0 = point(1),
      a1 = point(2),
      b0 = point(3),
      b1 = point(4),
      d = 1 + (i % 7);
    const p = a0.map((x, k) => x - b0[k]!),
      v = a1.map((x, k) => x - b1[k]! - p[k]!);
    const A = v.reduce((s, x) => s + x * x, 0),
      B = 2 * v.reduce((s, x, k) => s + x * p[k]!, 0),
      C = p.reduce((s, x) => s + x * x, 0) - d * d;
    // A convex quadratic dips below zero only at an endpoint or when its
    // discriminant is positive and the vertex lies strictly inside [0,1].
    const unsafe = C < 0 || A + B + C < 0 || (A > 0 && B < 0 && -B < 2 * A && B * B > 4 * A * C);
    const result = verify({
      ...r,
      minimumSeparation: d,
      maximumSpeedUnitsPerTick: 100,
      atoms: [
        { id: 'a', positions: [a0, a1] },
        { id: 'b', positions: [b0, b1] },
      ],
    });
    assert.equal(result.collisionIntervals > 0, unsafe, 'case ' + i);
  }
});
