import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateExponentWeightedPrimeQuditCorrelatedRound,
  type ExponentWeightedPrimeQuditCorrelatedRoundRequest,
} from '../src/research/exponent-weighted-prime-qudit-correlated-round.js';
import { verifyExponentWeightedPrimeQuditCorrelatedRound } from '../src/research/exponent-weighted-prime-qudit-correlated-round-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('same-block correlated accepted outputs are not iid marginals in a finite weighted second round', () => {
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
  const e = evaluateExponentWeightedPrimeQuditCorrelatedRound(r);
  assert.deepEqual(e.parentAcceptance, f(1, 2));
  assert.deepEqual(e.acceptance, f(1, 2));
  assert.deepEqual(e.conditionalAnyLogicalError, f(1, 2));
  assert.deepEqual(e.expectedRawStatesPerOutput, f(184));
  assert.equal(verifyExponentWeightedPrimeQuditCorrelatedRound(r, e).valid, true);
  const independent = {
    ...r,
    sourceBlocks: Array.from({ length: 4 }, (_, i) => ({
      id: String(i),
      slots: [{ targetSite: i, parentOutput: i % 2 }],
    })),
  };
  const sep = evaluateExponentWeightedPrimeQuditCorrelatedRound(independent);
  assert.deepEqual(sep.acceptance, f(3, 16));
  assert.deepEqual(sep.conditionalAnyLogicalError, f(1, 3));
  assert.deepEqual(sep.expectedRawStatesPerOutput, f(2944, 3));
  assert.equal(verifyExponentWeightedPrimeQuditCorrelatedRound(independent, sep).valid, true);
  assert.equal(verifyExponentWeightedPrimeQuditCorrelatedRound(independent, e).valid, false);
  const duplicate = {
    ...r,
    sourceBlocks: [
      {
        ...r.sourceBlocks[0]!,
        slots: [
          { targetSite: 0, parentOutput: 0 },
          { targetSite: 1, parentOutput: 0 },
        ],
      },
      r.sourceBlocks[1]!,
    ],
  };
  assert.throws(
    () => evaluateExponentWeightedPrimeQuditCorrelatedRound(duplicate),
    /more than once/,
  );
});
