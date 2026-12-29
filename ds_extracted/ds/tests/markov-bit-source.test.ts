import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateBinaryMarkovEntropy,
  evaluateToeplitzMarkovProjection,
} from '../src/research/markov-bit-source.js';
const p = (numerator: number, denominator: number) => ({ numerator, denominator });
const f = (numerator: number, denominator: number) => ({
  numerator: String(numerator),
  denominator: String(denominator),
});
const fair = { givenZero: p(1, 2), givenOne: p(1, 2) },
  memory = { givenZero: p(1, 10), givenOne: p(9, 10) };
const base = {
  contextId: 'declared-source',
  initialOne: p(1, 2),
  transitions: [memory, memory, memory],
  maxIntegerBits: 1024,
};
test('same fair marginal can hide low block min-entropy under readout memory', () => {
  const a = evaluateBinaryMarkovEntropy(base),
    b = evaluateBinaryMarkovEntropy({ ...base, transitions: [fair, fair, fair] });
  assert.deepEqual(a.finalMarginalOne, f(1, 2));
  assert.deepEqual(b.finalMarginalOne, f(1, 2));
  assert.deepEqual(a.maximumBlockProbability, f(729, 2000));
  assert.deepEqual(b.maximumBlockProbability, f(1, 16));
  assert.ok(a.blockMinEntropyBitsApprox < 2);
  assert.equal(b.blockMinEntropyBitsApprox, 4);
  assert.equal(a.blockMinEntropyWholeBitLowerBound, 1);
  assert.equal(b.blockMinEntropyWholeBitLowerBound, 4);
  assert.equal(a.physicalRandomnessCertified, false);
});
test('fixed Toeplitz seed does not guarantee extraction even for iid uniform bits', () => {
  const fairSource = { ...base, transitions: [fair, fair, fair], outputBits: 4, maxWork: 1000 };
  const identity = evaluateToeplitzMarkovProjection({ ...fairSource, seedBits: '0001000' });
  assert.deepEqual(identity.totalVariation, f(0, 1));
  const zero = evaluateToeplitzMarkovProjection({ ...fairSource, seedBits: '0000000' });
  assert.deepEqual(zero.totalVariation, f(15, 16));
  assert.deepEqual(zero.maximumOutputProbability, f(1, 1));
  assert.equal(zero.cryptographicExtractionCertified, false);
  const dependent = evaluateToeplitzMarkovProjection({
    ...base,
    outputBits: 4,
    maxWork: 1000,
    seedBits: '0001000',
  });
  assert.deepEqual(dependent.maximumOutputProbability, f(729, 2000));
  assert.equal(
    evaluateToeplitzMarkovProjection({ ...fairSource, seedBits: '0001000', maxWork: 1 })
      .totalVariation,
    null,
  );
  assert.equal(
    evaluateToeplitzMarkovProjection({ ...fairSource, seedBits: '0001000', maxIntegerBits: 5 })
      .totalVariation,
    null,
  );
});
test('exact time-dependent Viterbi maximum matches independent full outcome enumeration', () => {
  for (let i = 0; i < 40; i++) {
    const rows = Array.from({ length: 5 }, (_, j) => ({
      givenZero: p((i + j * 3) % 8, 7),
      givenOne: p((i * 2 + j) % 8, 7),
    }));
    const r = { ...base, initialOne: p(i % 8, 7), transitions: rows };
    let best = 0n;
    for (let w = 0; w < 64; w++) {
      let b = w & 1,
        mass = BigInt(b ? r.initialOne.numerator : 7 - r.initialOne.numerator);
      for (let j = 0; j < 5; j++) {
        const next = (w >> (j + 1)) & 1,
          q = b ? rows[j]!.givenOne.numerator : rows[j]!.givenZero.numerator;
        mass *= BigInt(next ? q : 7 - q);
        b = next;
      }
      if (mass > best) best = mass;
    }
    const result = evaluateBinaryMarkovEntropy(r).maximumBlockProbability;
    assert.equal(BigInt(result.numerator) * 7n ** 6n, best * BigInt(result.denominator));
  }
});
test('nontrivial fixed Toeplitz projection matches independent matrix multiplication and exact outcome mass', () => {
  const seedBits = '101101',
    outputBits = 3,
    r = { ...base, outputBits, seedBits, maxWork: 10000 };
  const a = evaluateToeplitzMarkovProjection(r),
    counts = new Map<string, bigint>();
  for (let raw = 0; raw < 16; raw++) {
    const bits = Array.from({ length: 4 }, (_, q) => (raw >> q) & 1);
    let mass = 1n;
    for (let i = 1; i < bits.length; i++) mass *= bits[i] === bits[i - 1] ? 9n : 1n;
    const out = Array.from({ length: outputBits }, (_, i) =>
      bits.reduce((s, b, j) => s ^ (b * Number(seedBits[3 - j + i])), 0),
    ).join('');
    counts.set(out, (counts.get(out) ?? 0n) + mass);
  }
  for (const row of a.outputDistribution!)
    assert.equal(
      BigInt(row.probability.numerator) * 2000n,
      (counts.get(row.bits) ?? 0n) * BigInt(row.probability.denominator),
    );
});
