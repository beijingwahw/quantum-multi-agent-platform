import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planTimedStabilizerMeasurements,
  type TimedStabilizerMeasurementRequest,
} from '../src/research/stabilizer-timed-measurement.js';
const product = ['X', 'Y', 'Z'].map((p) => ({
  id: p,
  generators: [p + 'I', 'I' + p],
  diagonalValues: [1, -1, -1, 1],
}));
const bell = { id: 'B', generators: ['XX', 'ZZ'], diagonalValues: [1, 1, 1, -3] };
const res = (settingId: string, setupTicks: number, attemptTicks: number, depth: number) => ({
  settingId,
  setupTicks,
  attemptTicks,
  maxAttempts: 256,
  twoQubitDepth: depth,
  twoQubitGates: depth,
});
const r: TimedStabilizerMeasurementRequest = {
  qubits: 2,
  observable: ['XX', 'YY', 'ZZ'].map((pauli) => ({ pauli, coefficient: 1 })),
  timeBudgetTicks: 100,
  maxTwoQubitDepth: 8,
  maxTwoQubitGatesPerRun: 8,
  forecastId: 'declared-profile',
  candidates: [
    {
      candidate: { id: 'product', scalarOffset: 0, settings: product },
      resources: product.map((p) => res(p.id, 1, 1, 0)),
    },
    {
      candidate: { id: 'bell', scalarOffset: 0, settings: [bell] },
      resources: [res('B', 5, 10, 2)],
    },
  ],
};
test('fewer settings do not guarantee better same-time variance under actual declared setup and shot costs', () => {
  const a = planTimedStabilizerMeasurements(r);
  assert.equal(a.selectedCandidate, 'product');
  for (const x of a.candidates) assert.ok(x.plan!.occupiedTicks + x.setupTicks <= 100);
  const faster = planTimedStabilizerMeasurements({
    ...r,
    candidates: [r.candidates[0]!, { ...r.candidates[1]!, resources: [res('B', 1, 1, 2)] }],
  });
  assert.equal(faster.selectedCandidate, 'bell');
  const capped = planTimedStabilizerMeasurements({ ...r, maxTwoQubitDepth: 0 });
  assert.equal(capped.candidates[1]!.status, 'resource-infeasible');
});
test('setting resource identity and merged-basis consistent declared profile are required', () => {
  assert.throws(
    () =>
      planTimedStabilizerMeasurements({
        ...r,
        candidates: [{ ...r.candidates[0]!, resources: [] }],
      }),
    /profile/,
  );
});

test('duplicate and conflicting resources reject; equal merged basis pays setup only once', () => {
  const base = r.candidates[0]!;
  const settings = [product[0]!, { ...product[0]!, id: 'X2' }];
  const candidate = { id: 'merged', scalarOffset: 0, settings };
  const request = {
    ...r,
    observable: [{ pauli: 'XX', coefficient: 2 }],
    candidates: [{ candidate, resources: [res('X', 2, 3, 0), res('X2', 2, 3, 0)] }],
  };
  const a = planTimedStabilizerMeasurements(request).candidates[0]!;
  assert.equal(a.setupTicks, 2);
  assert.equal(a.plan!.allocations.length, 1);
  assert.equal(a.plan!.allocations[0]!.attempts, 32);
  assert.throws(
    () =>
      planTimedStabilizerMeasurements({
        ...request,
        candidates: [{ candidate, resources: [res('X', 2, 3, 0), res('X2', 3, 3, 0)] }],
      }),
    /profiles disagree/,
  );
  assert.throws(
    () => planTimedStabilizerMeasurements({ ...r, candidates: [base, base] }),
    /Duplicate candidate/,
  );
});
test('constant estimator requires no execution; infeasible attempts cannot be promoted', () => {
  const a = planTimedStabilizerMeasurements({
    ...r,
    timeBudgetTicks: 1,
    candidates: [{ candidate: { id: 'constant', scalarOffset: 1, settings: [] }, resources: [] }],
  });
  assert.equal(a.candidates[0]!.status, 'constant-no-shots');
  assert.equal(a.candidates[0]!.setupTicks, 0);
  assert.deepEqual(a.candidates[0]!.mse, { numerator: '16', denominator: '1' });
  const b = planTimedStabilizerMeasurements({ ...r, timeBudgetTicks: 1 });
  assert.equal(b.selectedCandidate, null);
});
// Independent exhaustive enumeration of attempt triples; no shared DP.
test('declared time, shot caps and range-squared bounds match exhaustive allocations', () => {
  for (let i = 0; i < 24; i++) {
    const budget = 9 + (i % 10);
    const resources = product.map((p, j) => ({
      ...res(p.id, 1, ((i + j * 2) % 3) + 1, 0),
      maxAttempts: 3 + ((i + j) % 4),
    }));
    const a = planTimedStabilizerMeasurements({
      ...r,
      timeBudgetTicks: budget,
      candidates: [{ candidate: r.candidates[0]!.candidate, resources }],
    }).candidates[0]!;
    let best = Infinity;
    for (let x = 1; x <= resources[0]!.maxAttempts; x++)
      for (let y = 1; y <= resources[1]!.maxAttempts; y++)
        for (let z = 1; z <= resources[2]!.maxAttempts; z++) {
          if (
            3 +
              x * resources[0]!.attemptTicks +
              y * resources[1]!.attemptTicks +
              z * resources[2]!.attemptTicks <=
            budget
          )
            best = Math.min(best, 1 / x + 1 / y + 1 / z);
        }
    if (best === Infinity) assert.equal(a.mse, null);
    else assert.ok(Math.abs(Number(a.mse!.numerator) / Number(a.mse!.denominator) - best) < 1e-12);
  }
});
