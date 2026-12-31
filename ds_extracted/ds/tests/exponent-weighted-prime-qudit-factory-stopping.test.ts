import assert from 'node:assert/strict';
import { test } from 'node:test';
import { certifyExponentWeightedPrimeQuditFactoryStopping } from '../src/research/exponent-weighted-prime-qudit-factory-stopping.js';
import { verifyExponentWeightedPrimeQuditFactoryStopping } from '../src/research/exponent-weighted-prime-qudit-factory-stopping-replay.js';
const f = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
test('observable accepted-block stopping preserves correlated correct-count law and independently verifies negative-binomial cost', () => {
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

  const r = {
    round: parent,
    requiredAcceptedBlocks: 2,
    minimumModeledCorrectOutputs: 3,
    maximumAttempts: 3,
    maximumRawInputStates: 69,
    minimumJointProbability: f(1, 8),
    maxStates: 1000,
    maxTransitions: 1000,
    maxIntegerBits: 512,
  };
  const e = certifyExponentWeightedPrimeQuditFactoryStopping(r);
  assert.ok(e.certificate);
  assert.deepEqual(e.certificate.acceptedBlocksGoalProbability, f(1, 2));
  assert.deepEqual(e.certificate.jointGoalProbability, f(1, 8));
  assert.deepEqual(e.certificate.conditionalModeledCorrectOutputGoalProbability, f(1, 4));
  assert.deepEqual(e.certificate.expectedRawInputStates, f(253, 4));
  assert.equal(
    verifyExponentWeightedPrimeQuditFactoryStopping(r, e, 100000).status,
    'verified-weighted-qudit-observable-factory-stopping',
  );
  assert.equal(
    verifyExponentWeightedPrimeQuditFactoryStopping(r, e, 1).status,
    'independent-factory-work-withheld',
  );
  const altered = structuredClone(e);
  altered.certificate.jointGoalProbability = f(1, 2);
  assert.equal(
    verifyExponentWeightedPrimeQuditFactoryStopping(r, altered, 100000).status,
    'proof-mismatch',
  );
  const other = { ...r, minimumModeledCorrectOutputs: 2 },
    p = certifyExponentWeightedPrimeQuditFactoryStopping(other);
  assert.deepEqual(p.certificate?.jointGoalProbability, f(3, 8));
});
