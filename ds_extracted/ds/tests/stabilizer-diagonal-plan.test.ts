import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  planStabilizerDiagonalMeasurements,
  type StabilizerDiagonalPlanRequest,
} from '../src/research/stabilizer-diagonal-plan.js';
const frac = (x: { numerator: string; denominator: string }) =>
  Number(x.numerator) / Number(x.denominator);
const product = [
  { id: 'x', generators: ['XI', 'IX'], diagonalValues: [1, -1, -1, 1] },
  { id: 'y', generators: ['YI', 'IY'], diagonalValues: [1, -1, -1, 1] },
  { id: 'z', generators: ['ZI', 'IZ'], diagonalValues: [1, -1, -1, 1] },
];
const bell = { id: 'bell-setting', generators: ['XX', 'ZZ'], diagonalValues: [1, 1, 1, -3] };
const r: StabilizerDiagonalPlanRequest = {
  qubits: 2,
  observable: [
    { pauli: 'II', coefficient: 5 },
    { pauli: 'XX', coefficient: 1 },
    { pauli: 'YY', coefficient: 1 },
    { pauli: 'ZZ', coefficient: 1 },
  ],
  totalShots: 10,
  maxAllocationIterations: 100,
  candidates: [
    { id: 'product', scalarOffset: 5, settings: product },
    {
      id: 'bell',
      scalarOffset: 3,
      settings: [bell, { id: 'constant', generators: ['XI', 'IX'], diagonalValues: [2, 2, 2, 2] }],
    },
    { id: 'truncated', scalarOffset: 5, settings: [product[0]!, product[2]!] },
  ],
};
test('exact Bell signed diagonal reconstruction certifies scalar offset and residual bias separately', () => {
  const result = planStabilizerDiagonalMeasurements(r);
  assert.equal(result.selectedCandidate, 'bell');
  const [p, b, t] = result.candidates;
  assert.equal(p!.exactReconstruction, true);
  assert.equal(b!.exactReconstruction, true);
  assert.equal(b!.activeSettings, 1);
  assert.equal(
    b!.allocation!.settings.find((s) => s.sourceSettingIds.includes('constant'))?.selectedShots,
    0,
  );
  assert.equal(frac(b!.allocation!.selectedVarianceUpper), 0.4);
  assert.equal(frac(p!.allocation!.selectedVarianceUpper), 11 / 12);
  assert.equal(t!.exactReconstruction, false);
  assert.equal(frac(t!.arbitraryStateBiasUpper), 1);
  assert.deepEqual(t!.residualTerms, [
    { pauli: 'YY', coefficient: { numerator: '1', denominator: '1' } },
  ]);
});
test('feasible largest-remainder rule is not always optimal; exact marginal exchange improves it', () => {
  const a = planStabilizerDiagonalMeasurements({
    qubits: 1,
    observable: [
      { pauli: 'X', coefficient: 1 },
      { pauli: 'Z', coefficient: 2 },
    ],
    totalShots: 4,
    maxAllocationIterations: 100,
    candidates: [
      {
        id: 'candidate',
        scalarOffset: 0,
        settings: [
          { id: 'x', generators: ['X'], diagonalValues: [1, -1] },
          { id: 'z', generators: ['Z'], diagonalValues: [2, -2] },
        ],
      },
    ],
  });
  const alloc = a.candidates[0]!.allocation!;
  assert.deepEqual(
    alloc.settings.map((s) => s.balancedShots),
    [2, 2],
  );
  assert.deepEqual(
    alloc.settings.map((s) => s.selectedShots),
    [1, 3],
  );
  assert.equal(frac(alloc.balancedVarianceUpper), 2.5);
  assert.equal(frac(alloc.selectedVarianceUpper), 7 / 3);
  assert.equal(a.allFeasibleAllocationsProvenOptimal, true);
});
test('36 seeded integer allocations match exhaustive independent count reference', () => {
  let seed = 27;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 8;
  };
  for (let trial = 0; trial < 36; trial++) {
    const weights = Array.from({ length: 3 }, () => (next() % 20) + 1),
      T = (next() % 12) + 3;
    const axes = ['X', 'Y', 'Z'];
    const a = planStabilizerDiagonalMeasurements({
      qubits: 1,
      observable: axes.map((pauli, i) => ({ pauli, coefficient: weights[i]! })),
      totalShots: T,
      maxAllocationIterations: 100,
      candidates: [
        {
          id: 'p',
          scalarOffset: 0,
          settings: axes.map((g, i) => ({
            id: g,
            generators: [g],
            diagonalValues: [weights[i]!, -weights[i]!],
          })),
        },
      ],
    });
    let best = Infinity;
    for (let i = 1; i < T - 1; i++)
      for (let j = 1; j < T - i; j++) {
        const k = T - i - j;
        best = Math.min(best, weights[0]! ** 2 / i + weights[1]! ** 2 / j + weights[2]! ** 2 / k);
      }
    const got = frac(a.candidates[0]!.allocation!.selectedVarianceUpper);
    assert.ok(Math.abs(got - best) < 1e-10);
    assert.equal(a.selectionStatus, 'optimal-within-declared-menu');
  }
});
test('identical basis tables merge before variance; infeasible active settings and false basis certificates fail closed', () => {
  const cancel = planStabilizerDiagonalMeasurements({
    qubits: 1,
    observable: [{ pauli: 'I', coefficient: 2 }],
    totalShots: 0,
    maxAllocationIterations: 10,
    candidates: [
      {
        id: 'c',
        scalarOffset: 0,
        settings: [
          { id: 'a', generators: ['X'], diagonalValues: [2, 0] },
          { id: 'b', generators: ['X'], diagonalValues: [0, 2] },
        ],
      },
    ],
  });
  assert.equal(cancel.candidates[0]!.mergedSettings, 1);
  assert.equal(cancel.candidates[0]!.activeSettings, 0);
  assert.equal(cancel.candidates[0]!.exactReconstruction, true);
  const short = planStabilizerDiagonalMeasurements({ ...r, totalShots: 0 });
  assert.equal(short.selectedCandidate, null);
  assert.equal(short.selectionStatus, 'no-feasible-candidate');
  assert.throws(
    () =>
      planStabilizerDiagonalMeasurements({
        ...r,
        candidates: [{ ...r.candidates[0]!, settings: [{ ...bell, generators: ['XI', 'ZI'] }] }],
      }),
    /basis/,
  );
});
