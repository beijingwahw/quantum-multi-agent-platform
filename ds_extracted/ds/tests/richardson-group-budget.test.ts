import { evaluatePauliFoldingStudy } from '../src/research/pauli-folding-study.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateRichardsonGroupBudget,
  type RichardsonGroupBudgetRequest,
} from '../src/research/richardson-group-budget.js';
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);
const binary = (plus: number, minus: number) => [
  { value: -1, mass: minus },
  { value: 1, mass: plus },
];
const fixture: RichardsonGroupBudgetRequest = {
  contextId: 'same-pass-budget',
  reference: 'synthetic',
  idealMean: 0.8,
  order: 2,
  nativeGatesPerPass: 50,
  foldPassBudget: 20,
  groups: [
    {
      id: 'energy',
      maxAbsValue: 1,
      raw: binary(8, 2),
      folded: [
        { scale: 3, local: binary(7, 3), global: binary(6, 4) },
        { scale: 5, local: binary(6, 4), global: binary(5, 5) },
      ],
    },
  ],
};
test('dynamic integer allocation matches exhaustive exact-cost search for both folds', () => {
  const r = evaluateRichardsonGroupBudget(fixture);
  assert.equal(r.modeledNativeGateVisits, '1000');
  assert.equal(r.raw.shots, 20);
  for (const protocol of [r.local, r.global]) {
    assert.equal(
      protocol.allocations.reduce((sum, x) => sum + x.scale * x.shots, 0),
      20,
    );
    const a = protocol.allocations.map((c, i) => r.weights[i]! ** 2 * c.populationVariance);
    let optimum = Infinity;
    for (let i = 1; i < 20; i++)
      for (let j = 1; j < 7; j++)
        for (let k = 1; k < 5; k++)
          if (i + 3 * j + 5 * k === 20)
            optimum = Math.min(optimum, a[0]! / i + a[1]! / j + a[2]! / k);
    close(protocol.error.variance, optimum);
    assert.ok(protocol.shots < r.raw.shots);
    close(protocol.noSignalControl.mean, r.weights[0]! * 0.6);
    const controlVariance = protocol.allocations.reduce(
      (sum, c, i) =>
        sum + (r.weights[i]! ** 2 * (c.scale === 1 ? c.populationVariance : 1)) / c.shots,
      0,
    );
    close(protocol.noSignalControl.variance, controlVariance);
  }
});
test('joint grouped outcomes retain covariance instead of summing independent marginal variances', () => {
  const q: RichardsonGroupBudgetRequest = {
    ...fixture,
    idealMean: 0,
    order: 1,
    foldPassBudget: 14,
    groups: [
      {
        id: 'correlated',
        maxAbsValue: 2,
        raw: [
          { value: -2, mass: 1 },
          { value: 2, mass: 1 },
        ],
        folded: [
          {
            scale: 3,
            local: [
              { value: -2, mass: 1 },
              { value: 2, mass: 1 },
            ],
            global: [
              { value: -2, mass: 1 },
              { value: 2, mass: 1 },
            ],
          },
        ],
      },
      {
        id: 'anticorrelated',
        maxAbsValue: 2,
        raw: [{ value: 0, mass: 1 }],
        folded: [{ scale: 3, local: [{ value: 0, mass: 1 }], global: [{ value: 0, mass: 1 }] }],
      },
    ],
  };
  const r = evaluateRichardsonGroupBudget(q);
  const correlated = r.local.allocations.filter((a) => a.groupId === 'correlated');
  const anticorrelated = r.local.allocations.filter((a) => a.groupId === 'anticorrelated');
  assert.ok(correlated.every((a) => a.populationVariance === 4));
  assert.ok(anticorrelated.every((a) => a.populationVariance === 0));
  assert.equal(
    r.local.allocations.reduce((sum, a) => sum + a.scale * a.shots, 0),
    14,
  );
  let optimum = Infinity;
  for (let a = 1; a <= 14; a++)
    for (let b = 1; b <= 4; b++)
      for (let c = 1; c <= 14; c++)
        for (let d = 1; d <= 4; d++)
          if (a + 3 * b + c + 3 * d === 14) optimum = Math.min(optimum, 9 / a + 1 / b);
  close(r.local.error.variance, optimum);
});
test('identical deterministic populations use full cost without false improvement', () => {
  const q: RichardsonGroupBudgetRequest = {
    ...fixture,
    idealMean: 1,
    groups: [
      {
        id: 'deterministic',
        maxAbsValue: 1,
        raw: [{ value: 1, mass: 1 }],
        folded: [
          { scale: 3, local: [{ value: 1, mass: 1 }], global: [{ value: 1, mass: 1 }] },
          { scale: 5, local: [{ value: 1, mass: 1 }], global: [{ value: 1, mass: 1 }] },
        ],
      },
    ],
  };
  const r = evaluateRichardsonGroupBudget(q);
  close(r.local.error.mse, 0);
  close(r.global.error.mse, 0);
  assert.equal(r.local.modeledImprovement, false);
  assert.equal(r.global.modeledImprovement, false);
  assert.equal(
    r.global.allocations.reduce((sum, a) => sum + a.scale * a.shots, 0),
    q.foldPassBudget,
  );
});
test('incomplete folding, unphysical outcomes and excessive work fail closed', () => {
  assert.throws(() => evaluateRichardsonGroupBudget({ ...fixture, foldPassBudget: 8 }), /fund/);
  assert.throws(() => evaluateRichardsonGroupBudget({ ...fixture, maxWork: 1 }), /work limit/);
  assert.throws(
    () =>
      evaluateRichardsonGroupBudget({
        ...fixture,
        groups: [
          {
            ...fixture.groups[0]!,
            folded: [fixture.groups[0]!.folded[0]!, fixture.groups[0]!.folded[0]!],
          },
        ],
      }),
    /factors/,
  );
  assert.throws(
    () =>
      evaluateRichardsonGroupBudget({
        ...fixture,
        groups: [{ ...fixture.groups[0]!, raw: [{ value: 2, mass: 1 }] }],
      }),
    /population outcome/,
  );
  assert.throws(() => evaluateRichardsonGroupBudget({ ...fixture, idealMean: 2 }), /support/);
  assert.throws(
    () =>
      evaluateRichardsonGroupBudget({
        ...fixture,
        groups: [
          {
            ...fixture.groups[0]!,
            raw: [
              { value: -1, mass: Number.MAX_SAFE_INTEGER },
              { value: 1, mass: 1 },
            ],
          },
        ],
      }),
    /denominator/,
  );
});

test('rational single-Pauli fold populations crosscheck the exact transfer reference', () => {
  const pops = (scale: number) => [
    { value: -1, mass: 4 ** scale - 3 ** scale },
    { value: 1, mass: 4 ** scale + 3 ** scale },
  ];
  const study = evaluatePauliFoldingStudy({
    contextId: 'rational-pop',
    initialBasis: '0',
    p: 1 / 8,
    order: 2,
    rotations: [{ pauli: 'I', angle: 0, faults: [{ pauli: 'X', rate: 1 }] }],
    observables: [{ id: 'Z', terms: [{ pauli: 'Z', weight: 1 }] }],
  });
  const budget = evaluateRichardsonGroupBudget({
    ...fixture,
    contextId: 'rational-pop',
    idealMean: 1,
    reference: 'exact-simulation',
    groups: [
      {
        id: 'Z',
        maxAbsValue: 1,
        raw: pops(1),
        folded: [
          { scale: 3, local: pops(3), global: pops(3) },
          { scale: 5, local: pops(5), global: pops(5) },
        ],
      },
    ],
  });
  const result = study.results[0]!;
  close(budget.local.error.mean, result.localEstimate);
  close(budget.global.error.mean, result.globalEstimate);
  budget.local.allocations.forEach((a, i) => close(a.mean, result.localNodeMeans[i]!));
  budget.global.allocations.forEach((a, i) => close(a.mean, result.globalNodeMeans[i]!));
});
