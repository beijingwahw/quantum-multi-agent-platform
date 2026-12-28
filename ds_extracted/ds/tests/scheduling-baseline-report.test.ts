import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSchedulingResults } from '../src/research/scheduling-baseline-report.js';

import { propagateJobShopWindows, validateJobShopSchedule } from '../src/core/job-shop-windows.js';

const q = {
  objective: 10,
  feasible: true,
  wallClockMs: 2,
  resourceCost: { logicalQubits: 4 },
} as const;

test('requires proven classical optimum before allowing an advantage claim', () => {
  const result = compareSchedulingResults(
    { backend: 'cp-sat', objective: 10, provenOptimal: false, wallClockMs: 10, feasible: true },
    q,
  );
  assert.equal(result.conclusion, 'inconclusive');
  assert.equal(result.advantageClaimAllowed, false);
});

test('records a classical win against a proven optimum', () => {
  const result = compareSchedulingResults(
    { backend: 'milp', objective: 12, provenOptimal: true, wallClockMs: 10, feasible: true },
    q,
  );
  assert.equal(result.conclusion, 'classical-baseline-wins');
  assert.equal(result.objectiveGap, 1 / 6);
});

test('does not infer a conclusion from infeasible samples', () => {
  const result = compareSchedulingResults(
    { backend: 'cp-sat', objective: 12, provenOptimal: true, wallClockMs: 10, feasible: true },
    { ...q, feasible: false },
  );
  assert.equal(result.objectiveGap, null);
  assert.equal(result.conclusion, 'inconclusive');
});

test('handles makespan minimisation without reversing the conclusion', () => {
  const result = compareSchedulingResults(
    {
      backend: 'cp-sat',
      objective: 20,
      objectiveSense: 'minimize',
      provenOptimal: true,
      wallClockMs: 10,
      feasible: true,
    },
    {
      ...q,
      objective: 20,
      objectiveSense: 'minimize',
      wallClockMs: 2,
    },
  );
  assert.equal(result.objectiveGap, 0);
  assert.equal(result.quantumMatchesProvenOptimum, true);
  assert.equal(result.advantageClaimAllowed, false);
  assert.equal(result.conclusion, 'quantum-matches-proven-optimum');
});

test('reports a classical win when quantum makespan is larger', () => {
  const result = compareSchedulingResults(
    {
      backend: 'milp',
      objective: 10,
      objectiveSense: 'minimize',
      provenOptimal: true,
      wallClockMs: 10,
      feasible: true,
    },
    { ...q, objective: 12, objectiveSense: 'minimize' },
  );
  assert.equal(result.objectiveGap, 0.2);
  assert.equal(result.conclusion, 'classical-baseline-wins');
  assert.equal(result.advantageClaimAllowed, false);
});

test('rejects comparisons that silently mix objective senses', () => {
  assert.throws(
    () =>
      compareSchedulingResults(
        {
          backend: 'cp-sat',
          objective: 10,
          objectiveSense: 'minimize',
          provenOptimal: true,
          wallClockMs: 10,
          feasible: true,
        },
        { ...q, objectiveSense: 'maximize' },
      ),
    /objectiveSense must match/,
  );
});

test('rejects malformed quantum resource accounting', () => {
  assert.throws(
    () =>
      compareSchedulingResults(
        { backend: 'cp-sat', objective: 10, provenOptimal: true, wallClockMs: 10, feasible: true },
        { ...q, resourceCost: { physicalQubits: -1 } },
      ),
    /resourceCost\.physicalQubits/,
  );
  assert.throws(
    () =>
      compareSchedulingResults(
        { backend: 'cp-sat', objective: 10, provenOptimal: true, wallClockMs: 10, feasible: true },
        { ...q, resourceCost: { depth: 1.5 } },
      ),
    /resourceCost\.depth/,
  );
});

test('rejects a feasible claim better than a proven optimum in either objective sense', () => {
  for (const objectiveSense of ['minimize', 'maximize'] as const) {
    const baseline = {
      backend: 'cp-sat',
      objective: 6,
      objectiveSense,
      provenOptimal: true,
      feasible: true,
      wallClockMs: 10,
    } as const;
    const objective = objectiveSense === 'minimize' ? 5 : 7;
    const result = compareSchedulingResults(baseline, { ...q, objective, objectiveSense });
    assert.equal(result.conclusion, 'evidence-inconsistent');
    assert.equal(result.objectiveGap, -1 / 6);
    assert.equal(result.quantumMatchesProvenOptimum, false);
    assert.equal(result.advantageClaimAllowed, false);
  }
});

test('quarantines inconsistent exact bounds and nonfinite gap diagnostics', () => {
  const baseline = {
    backend: 'milp',
    objective: 6,
    objectiveSense: 'minimize',
    provenOptimal: true,
    feasible: true,
    wallClockMs: 10,
  } as const;
  assert.equal(
    compareSchedulingResults({ ...baseline, objectiveBound: 5 }, { ...q, objective: 6 }).conclusion,
    'evidence-inconsistent',
  );
  assert.equal(
    compareSchedulingResults({ ...baseline, objectiveBound: 7 }, { ...q, objective: 6 }).conclusion,
    'evidence-inconsistent',
  );
  assert.equal(
    compareSchedulingResults({ ...baseline, objectiveBound: 6 }, { ...q, objective: 6 })
      .quantumMatchesProvenOptimum,
    true,
  );
  assert.equal(
    compareSchedulingResults(
      { ...baseline, objective: Number.MAX_VALUE },
      { ...q, objective: -Number.MAX_VALUE },
    ).objectiveGap,
    null,
  );
});

test('checks claimed makespan against an independently validated fixed-resource witness', () => {
  const operations = [
    { id: 'a', resource: 'R1', duration: 3 },
    { id: 'b', resource: 'R1', duration: 1 },
    { id: 'c', resource: 'R2', duration: 5, after: ['b'] },
  ];
  const starts = new Map([
    ['a', 1],
    ['b', 0],
    ['c', 1],
  ]);
  assert.equal(validateJobShopSchedule(operations, starts, 6), 6);
  assert.equal(propagateJobShopWindows(operations, 6).lowerBound, 6);
  assert.equal(validateJobShopSchedule(operations, starts, 5), null);
  const result = compareSchedulingResults(
    {
      backend: 'exact-custom',
      objective: 6,
      objectiveBound: 6,
      objectiveSense: 'minimize',
      provenOptimal: true,
      feasible: true,
      wallClockMs: 10,
    },
    { ...q, objective: 5, objectiveSense: 'minimize' },
  );
  assert.equal(result.conclusion, 'evidence-inconsistent');
});
