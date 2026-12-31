import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateProjectiveQpeCost,
  type ProjectiveQpeRequest,
} from '../src/research/projective-qpe-cost-ledger.js';
const f = (p: number, q = 1) => ({ numerator: String(p), denominator: String(q) });
const r: ProjectiveQpeRequest = {
  contextId: 'symmetry',
  modelDigest: 'ideal-levels',
  assumptions: 'diagonal-commuting-filters-iid-restarts',
  levels: [
    { id: 'ground', initialMass: f(1, 10), target: true, qpeTargetReadout: f(1) },
    { id: 'inside', initialMass: f(1, 10), target: false, qpeTargetReadout: f(1) },
    { id: 'outside', initialMass: f(8, 10), target: false, qpeTargetReadout: f(1) },
  ],
  preparation: { ticks: 2, physicalQubits: 10 },
  phaseEstimation: { ticks: 100, physicalQubits: 20 },
  maxRationalBits: 256,
  filters: [
    {
      id: 'A',
      resources: { ticks: 3, physicalQubits: 12 },
      survival: [
        { levelId: 'ground', probability: f(1) },
        { levelId: 'inside', probability: f(1) },
        { levelId: 'outside', probability: f(0) },
      ],
    },
  ],
};
test('projection raises conditional ground mass but the savings are early rejection not target amplification', () => {
  const e = evaluateProjectiveQpeCost(r);
  assert.deepEqual(e.baseline.jointQualifiedProbability, f(1, 10));
  assert.deepEqual(e.projected.conditionalQualifiedProbability, f(1, 2));
  assert.deepEqual(e.projected.jointQualifiedProbability, f(1, 10));
  assert.deepEqual(e.projected.ticksPerAttempt, f(25));
  assert.deepEqual(e.projected.expectedTicksPerQualified, f(250));
  assert.deepEqual(e.baseline.expectedTicksPerQualified, f(1020));
  assert.equal(e.preservesUnconditionalQualifiedMass, true);
});
test('commuting filter order changes expected early-rejection cost, not final qualified mass', () => {
  const B = {
    id: 'B',
    resources: { ticks: 10, physicalQubits: 30 },
    survival: [
      { levelId: 'ground', probability: f(1) },
      { levelId: 'inside', probability: f(0) },
      { levelId: 'outside', probability: f(1) },
    ],
  };
  const a = evaluateProjectiveQpeCost({ ...r, filters: [r.filters[0]!, B] });
  const b = evaluateProjectiveQpeCost({ ...r, filters: [B, r.filters[0]!] });
  assert.deepEqual(a.projected.jointQualifiedProbability, b.projected.jointQualifiedProbability);
  assert.deepEqual(a.projected.ticksPerAttempt, f(17));
  assert.deepEqual(b.projected.ticksPerAttempt, f(247, 10));
  assert.equal(a.projected.peakPhysicalQubits, 30);
});
test('lossy target filter can raise conditional success yet be worse than direct; no success cannot be priced', () => {
  const filter = {
    ...r.filters[0]!,
    resources: { ticks: 180, physicalQubits: 12 },
    survival: [
      { levelId: 'ground', probability: f(1, 2) },
      { levelId: 'inside', probability: f(0) },
      { levelId: 'outside', probability: f(0) },
    ],
  };
  const e = evaluateProjectiveQpeCost({ ...r, filters: [filter] });
  assert.deepEqual(e.projected.conditionalQualifiedProbability, f(1));
  assert.equal(e.preservesUnconditionalQualifiedMass, false);
  assert.equal(e.preferredExpectedTickRoute, 'baseline');
  const none = evaluateProjectiveQpeCost({
    ...r,
    filters: [{ ...filter, survival: filter.survival.map((s) => ({ ...s, probability: f(0) })) }],
  });
  assert.equal(none.projected.expectedTicksPerQualified, null);
  assert.throws(
    () =>
      evaluateProjectiveQpeCost({
        ...r,
        filters: [{ ...filter, survival: filter.survival.slice(1) }],
      }),
    /complete/,
  );
});

test('64 seeded prefix-cost ledgers agree with independent exhaustive ticket histories', () => {
  let state = 341;
  const draw = (n: number) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const masses = [1, 1, 2],
      qpe = 1 + draw(4),
      cost = [1 + draw(6), 1 + draw(6), 1 + draw(6)];
    const probabilities = Array.from({ length: 3 }, () => Array.from({ length: 3 }, () => draw(5)));
    const input: ProjectiveQpeRequest = {
      ...r,
      levels: masses.map((m, i) => ({
        id: String(i),
        initialMass: f(m, 4),
        target: i === 0,
        qpeTargetReadout: f(qpe, 4),
      })),
      filters: probabilities.map((row, i) => ({
        id: 'f' + i,
        resources: { ticks: cost[i]!, physicalQubits: 5 + i },
        survival: row.map((p, j) => ({ levelId: String(j), probability: f(p, 4) })),
      })),
    };
    let totalCost = 0,
      qualified = 0;
    for (let level = 0; level < 3; level++)
      for (let x = 0; x < 4; x++)
        for (let y = 0; y < 4; y++)
          for (let z = 0; z < 4; z++)
            for (let q = 0; q < 4; q++) {
              let ticks = input.preparation.ticks,
                accepted = true;
              for (const [i, ticket] of [x, y, z].entries()) {
                ticks += cost[i]!;
                if (ticket >= probabilities[i]![level]!) {
                  accepted = false;
                  break;
                }
              }
              if (accepted) {
                ticks += input.phaseEstimation.ticks;
                if (level === 0 && q < qpe) qualified += masses[level]!;
              }
              totalCost += ticks * masses[level]!;
            }
    const report = evaluateProjectiveQpeCost(input);
    const perAttempt = report.projected.ticksPerAttempt!,
      joint = report.projected.jointQualifiedProbability!;
    assert.equal(
      BigInt(perAttempt.numerator) * 1024n,
      BigInt(totalCost) * BigInt(perAttempt.denominator),
    );
    assert.equal(BigInt(joint.numerator) * 1024n, BigInt(qualified) * BigInt(joint.denominator));
    if (qualified === 0) assert.equal(report.projected.expectedTicksPerQualified, null);
    else {
      const cost = report.projected.expectedTicksPerQualified!;
      assert.equal(
        BigInt(cost.numerator) * BigInt(qualified),
        BigInt(totalCost) * BigInt(cost.denominator),
      );
    }
  }
});
