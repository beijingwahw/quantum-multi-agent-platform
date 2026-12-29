import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePairedDecoderBinaryInference as infer } from '../src/research/paired-decoder-binary-inference.js';
test('exact signed directed interval contains independent Hoeffding reference for 100 paired populations', () => {
  for (let i = 1; i <= 100; i++) {
    const both = i * 1000,
      neither = i * 5,
      a = i * 11,
      b = i * 17,
      confidence = 0.9 + (i % 9) / 100;
    const q = infer({
      bothCorrect: both,
      neitherCorrect: neither,
      candidateOnlyCorrect: a,
      baselineOnlyCorrect: b,
      confidence,
      maxExactDiscordant: 1,
    });
    const n = both + neither + a + b,
      center = (a - b) / n,
      eps = Math.sqrt((2 * Math.log(2 / (1 - confidence))) / n),
      v = q.simultaneousDeclaredIidDifferenceInterval;
    assert.ok(v.lower <= Math.max(-1, center - eps));
    assert.ok(v.upper >= Math.min(1, center + eps));
    assert.equal(q.mcnemarStatus, 'discordant-budget-exceeded');
  }
});
test('exact conditional binomial p includes discordant zero and extreme cases', () => {
  const a = infer({
    bothCorrect: 8,
    neitherCorrect: 1,
    candidateOnlyCorrect: 10,
    baselineOnlyCorrect: 0,
    confidence: 0.95,
    maxExactDiscordant: 100,
  });
  assert.deepEqual(a.exactMcNemarP, { numerator: '1', denominator: '512' });
  const b = infer({
    bothCorrect: 8,
    neitherCorrect: 1,
    candidateOnlyCorrect: 0,
    baselineOnlyCorrect: 0,
    confidence: 0.95,
    maxExactDiscordant: 100,
  });
  assert.deepEqual(b.exactMcNemarP, { numerator: '1', denominator: '1' });
});
