import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  freezePooledStabilizerSchedule,
  evaluatePooledStabilizerVariance,
  type PooledStabilizerSchedule,
} from '../src/research/stabilizer-pooled-variance.js';
const s: PooledStabilizerSchedule = {
  qubits: 2,
  scheduleId: 'fixed',
  frozenAt: 1,
  observable: [
    { pauli: 'ZI', coefficient: 1 },
    { pauli: 'IZ', coefficient: 2 },
    { pauli: 'II', coefficient: 3 },
  ],
  settings: [
    { id: 'zz', generators: ['ZI', 'IZ'], shots: 2 },
    { id: 'zx', generators: ['ZI', 'IX'], shots: 3 },
  ],
};
const run = (schedule: PooledStabilizerSchedule, w: readonly number[], v: readonly number[]) =>
  evaluatePooledStabilizerVariance({
    schedule,
    frozenScheduleDigest: freezePooledStabilizerSchedule(schedule).scheduleDigest,
    exactStateEvidence: {
      stateId: 'population',
      evaluatedAt: 2,
      origin: 'declared-exact-distributions',
      settings: [
        { id: 'zz', probabilityWeights: w },
        { id: 'zx', probabilityWeights: v },
      ],
    },
  });
const number = (v: { numerator: string; denominator: string }) =>
  Number(v.numerator) / Number(v.denominator);
test('pooled coverage and shared-shot covariance are exact, not an independence shortcut', () => {
  assert.deepEqual(freezePooledStabilizerSchedule(s).coverage, [
    { pauli: 'ZI', hits: '5' },
    { pauli: 'IZ', hits: '2' },
  ]);
  const correlated = run(s, [1, 0, 0, 1], [1, 1, 1, 1]);
  assert.equal(number(correlated.exactConditionalVariance), 3);
  assert.equal(number(correlated.diagonalOnlyVarianceDiagnostic), 2.2);
  assert.equal(number(correlated.representedMean), 3);
  const anti = run(s, [0, 1, 1, 0], [1, 1, 1, 1]);
  assert.equal(number(anti.exactConditionalVariance), 1.4);
  assert.equal(number(anti.diagonalOnlyVarianceDiagnostic), 2.2);
});
test('signed Bell subgroup retains YY=-XX*ZZ and omitted terms remain bias', () => {
  const schedule = {
    ...s,
    observable: [
      { pauli: 'XX', coefficient: 1 },
      { pauli: 'YY', coefficient: 1 },
      { pauli: 'ZI', coefficient: 2 },
    ],
    settings: [
      { id: 'zz', generators: ['XX', 'ZZ'], shots: 4 },
      { id: 'zx', generators: ['XX', 'ZZ'], shots: 4 },
    ],
  };
  const a = run(schedule, [1, 0, 0, 0], [1, 0, 0, 0]);
  assert.equal(number(a.representedMean), 0);
  assert.equal(number(a.exactConditionalVariance), 0);
  assert.deepEqual(a.omittedTerms, [{ pauli: 'ZI', coefficient: '2' }]);
  assert.equal(number(a.conditionalMseUpper), 4);
  assert.equal(a.exactReconstruction, false);
});
test('frozen schedule identity, causal evaluation and common moments are fail closed', () => {
  assert.throws(() => run(s, [1, 0, 0, 0], [1, 1, 1, 1]), /Inconsistent common-state/);
  const evidence = {
    stateId: 'population',
    evaluatedAt: 2,
    origin: 'declared-exact-distributions' as const,
    settings: [
      { id: 'zz', probabilityWeights: [1, 1, 1, 1] },
      { id: 'zx', probabilityWeights: [1, 1, 1, 1] },
    ],
  };
  const digest = freezePooledStabilizerSchedule(s).scheduleDigest;
  assert.throws(
    () =>
      evaluatePooledStabilizerVariance({
        schedule: { ...s, frozenAt: 0 },
        frozenScheduleDigest: digest,
        exactStateEvidence: evidence,
      }),
    /Unmatched frozen/,
  );
  assert.throws(
    () =>
      evaluatePooledStabilizerVariance({
        schedule: s,
        frozenScheduleDigest: digest,
        exactStateEvidence: { ...evidence, evaluatedAt: 1 },
      }),
    /Unmatched frozen/,
  );
});
test('36 seeded common diagonal states match direct pooled pair covariance oracle', () => {
  for (let i = 0; i < 36; i++) {
    const w = Array.from({ length: 4 }, (_, j) => 1 + ((i * 11 + j * 7 + i * j) % 17));
    const v = [w[0]! + w[2]!, w[1]! + w[3]!, w[0]! + w[2]!, w[1]! + w[3]!];
    const n = 2 + (i % 7),
      m = 1 + (i % 5);
    const schedule = {
      ...s,
      settings: [
        { ...s.settings[0]!, shots: n },
        { ...s.settings[1]!, shots: m },
      ],
    };
    const moment = (mask: number) =>
      w.reduce(
        (a, b, j) =>
          a +
          b *
            (mask === 1
              ? j & 1
                ? -1
                : 1
              : mask === 2
                ? j & 2
                  ? -1
                  : 1
                : ((j & 1) !== 0) === ((j & 2) !== 0)
                  ? 1
                  : -1),
        0,
      ) / w.reduce((a, b) => a + b, 0);
    const x = moment(1),
      y = moment(2),
      z = moment(3);
    const expected = (1 - x * x) / (n + m) + (4 * (1 - y * y)) / n + (4 * (z - x * y)) / (n + m);
    assert.ok(Math.abs(number(run(schedule, w, v).exactConditionalVariance) - expected) < 1e-12);
  }
});
