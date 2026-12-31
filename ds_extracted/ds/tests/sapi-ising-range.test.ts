import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  prepareExactSapiRange,
  type SapiIsingRangeRequest,
} from '../src/core/qpu/sapi-ising-range.js';
const model = {
  topology: {
    solverName: 'fixture',
    graphId: 'g',
    numVariables: 3,
    orderedQubits: [0, 1, 2],
    orderedCouplers: [
      [0, 1],
      [0, 2],
    ] as const,
  },
  logicalToPhysical: [0, 1, 2],
  linear: [1, 0, 0],
  quadratic: [
    { left: 0, right: 1, coefficient: -6 },
    { left: 0, right: 2, coefficient: 2 },
  ],
};
const r: SapiIsingRangeRequest = {
  model,
  graphId: 'g',
  linearRange: [-2, 2],
  couplingRange: [-2, 1],
  couplingSum: { kind: 'per-qubit', range: [-1, 1] },
  maxDownscaleExponent: 20,
};
test('exact power-of-two scale respects asymmetric coefficient and signed per-qubit ranges', () => {
  const a = prepareExactSapiRange(r);
  assert.equal(a.downscaleExponent, 3); // qubit 1 has signed sum -6
  assert.equal(a.model.linear[0], 0.125);
  assert.deepEqual(
    a.model.quadratic.map((e) => e.coefficient),
    [-0.75, 0.25],
  );
  assert.equal(a.requestedAutoScale, false);
  assert.throws(
    () => prepareExactSapiRange({ ...r, minNonzeroMagnitude: 0.2 }),
    /minimum magnitude/,
  );
});
test('per-group manifest is distinct from per-qubit sums, must cover every active endpoint incidence', () => {
  const model2 = {
    ...model,
    quadratic: [
      { left: 0, right: 1, coefficient: -2 },
      { left: 0, right: 2, coefficient: 2 },
    ],
  };
  const p = {
    ...r,
    model: model2,
    couplingRange: [-2, 2] as const,
    couplingSum: { kind: 'per-qubit' as const, range: [-2, 2] as const },
  };
  assert.equal(prepareExactSapiRange(p).downscaleExponent, 0);
  const group = {
    ...p,
    couplingSum: {
      kind: 'per-group' as const,
      range: [-1, 1] as const,
      groups: [
        { qubit: 0, neighbors: [1] },
        { qubit: 0, neighbors: [2] },
        { qubit: 1, neighbors: [0] },
        { qubit: 2, neighbors: [0] },
      ],
    },
  };
  assert.equal(prepareExactSapiRange(group).downscaleExponent, 1);
  assert.throws(
    () =>
      prepareExactSapiRange({
        ...group,
        couplingSum: { ...group.couplingSum, groups: group.couplingSum.groups.slice(0, -1) },
      }),
    /omits/,
  );
  assert.throws(
    () =>
      prepareExactSapiRange({
        ...group,
        couplingSum: {
          ...group.couplingSum,
          groups: [...group.couplingSum.groups, group.couplingSum.groups[0]!],
        },
      }),
    /Duplicate/,
  );
});
test('cannot erase a logical subnormal while downscaling a chain penalty', () => {
  assert.throws(
    () => prepareExactSapiRange({ ...r, model: { ...model, linear: [Number.MIN_VALUE, 0, 0] } }),
    /round or erase/,
  );
  assert.throws(() => prepareExactSapiRange({ ...r, graphId: 'old' }), /unmatched/);
});
