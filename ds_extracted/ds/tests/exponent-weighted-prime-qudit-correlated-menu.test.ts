import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ExponentWeightedPrimeQuditCorrelatedRoundRequest } from '../src/research/exponent-weighted-prime-qudit-correlated-round.js';
import { selectExponentWeightedPrimeQuditCorrelatedMenu } from '../src/core/qpu/exponent-weighted-prime-qudit-correlated-menu.js';
import { verifyExponentWeightedPrimeQuditCorrelatedMenu } from '../src/core/qpu/exponent-weighted-prime-qudit-correlated-menu-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('correlation-aware finite source menu chooses less correlated expensive wiring when original error cap excludes cheaper recipe', () => {
  const points = Array.from({ length: 25 }, (_, i) => [Math.floor(i / 5), i % 5] as const);
  const rows = [
    (_x: number, _y: number) => 1,
    (x: number, _y: number) => x,
    (x: number, y: number) => y,
    (x: number, _y: number) => x * x,
    (x: number, y: number) => x * y,
    (x: number, y: number) => y * y,
  ].map((fn) => points.map(([x, y]) => fn(x, y) % 5));
  const parent = {
    code: { prime: 5, rows, exponents: Array<number>(25).fill(1), punctures: [0, 5] },
    siteWeights: Array.from({ length: 23 }, (_, i) =>
      i === 8 ? [1, 1, 0, 0, 0] : i === 13 ? [1, 0, 0, 1, 0] : [1, 0, 0, 0, 0],
    ),
    maxStates: 15625,
    maxTransitions: 1000,
    maxIntegerBits: 256,
  };
  const target = {
    prime: 5,
    rows: [Array<number>(5).fill(1), [0, 1, 2, 3, 4]],
    exponents: Array<number>(5).fill(1),
    punctures: [0],
  };
  const r: ExponentWeightedPrimeQuditCorrelatedRoundRequest = {
    parent,
    target,
    sourceBlocks: [
      {
        id: 'a',
        slots: [
          { targetSite: 0, parentOutput: 0 },
          { targetSite: 1, parentOutput: 1 },
        ],
      },
      {
        id: 'b',
        slots: [
          { targetSite: 2, parentOutput: 0 },
          { targetSite: 3, parentOutput: 1 },
        ],
      },
    ],
    maxStates: 25,
    maxTransitions: 1000,
    maxIntegerBits: 256,
  };

  const { sourceBlocks, ...model } = r;
  const q = {
    model,
    candidates: [
      { id: 'correlated', sourceBlocks },
      {
        id: 'separate',
        sourceBlocks: Array.from({ length: 4 }, (_, i) => ({
          id: String(i),
          slots: [{ targetSite: i, parentOutput: i % 2 }],
        })),
      },
    ],
    minimumAcceptance: f(0),
    maximumConditionalAverageLogicalError: f(1),
    maximumExpectedRawStatesPerOutput: f(1000),
    maximumSourceBlocks: 4,
    maximumAggregateTransitions: 2000,
    maxResourceIntegerBits: 256,
  };
  const a = selectExponentWeightedPrimeQuditCorrelatedMenu(q);
  assert.equal(a.certificate?.selectedId, 'correlated');
  assert.equal(
    verifyExponentWeightedPrimeQuditCorrelatedMenu(q, a).certificate?.selectedId,
    'correlated',
  );
  const tight = { ...q, maximumConditionalAverageLogicalError: f(2, 5) },
    b = selectExponentWeightedPrimeQuditCorrelatedMenu(tight);
  assert.equal(b.certificate?.selectedId, 'separate');
  assert.equal(
    verifyExponentWeightedPrimeQuditCorrelatedMenu(tight, b).certificate?.selectedId,
    'separate',
  );
  assert.equal(verifyExponentWeightedPrimeQuditCorrelatedMenu(tight, a).status, 'proof-mismatch');
});
