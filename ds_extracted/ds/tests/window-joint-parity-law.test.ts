import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  evaluateWindowJointParityLaw as law,
  type WindowJointParityLawRequest,
} from '../src/research/window-joint-parity-law.js';
const context = {
  contextId: 'ctx',
  planDigest: 'declared',
  orderedWindowIds: ['w0', 'w1'],
  logicalOrder: ['L'],
  maxRationalBits: 512,
  maxWork: 10000,
};
const outcome = (a: string, b: string, n: number, d: number) => ({
  errorWords: [a, b],
  probability: { numerator: n, denominator: d },
});
test('identical local marginals have different terminal parity risk under correlated, independent and exclusive windows', () => {
  const correlated = law({
    ...context,
    outcomes: [outcome('0', '0', 9, 10), outcome('1', '1', 1, 10)],
  });
  const independent = law({
    ...context,
    outcomes: [
      outcome('0', '0', 81, 100),
      outcome('0', '1', 9, 100),
      outcome('1', '0', 9, 100),
      outcome('1', '1', 1, 100),
    ],
  });
  const exclusive = law({
    ...context,
    outcomes: [outcome('0', '0', 8, 10), outcome('0', '1', 1, 10), outcome('1', '0', 1, 10)],
  });
  assert.deepEqual(
    correlated.comparison[0]?.windowMarginalErrors,
    independent.comparison[0]?.windowMarginalErrors,
  );
  assert.deepEqual(
    exclusive.comparison[0]?.windowMarginalErrors,
    independent.comparison[0]?.windowMarginalErrors,
  );
  for (const x of [correlated, independent, exclusive])
    assert.deepEqual(x.comparison[0]?.hypotheticalIndependentWindowTerminalError, {
      numerator: '9',
      denominator: '50',
    });
  assert.deepEqual(correlated.exactAnyTerminalLogicalError, { numerator: '0', denominator: '1' });
  assert.deepEqual(independent.exactAnyTerminalLogicalError, { numerator: '9', denominator: '50' });
  assert.deepEqual(exclusive.exactAnyTerminalLogicalError, { numerator: '1', denominator: '5' });
});
test('64 exhaustive independent integer outcome ledgers reproduce terminal word, per-bit and any-error masses', () => {
  let seed = 13;
  const rng = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 8) % n;
  };
  for (let c = 0; c < 64; c++) {
    const w = 1 + rng(3),
      l = 1 + rng(3),
      maximum = 2 ** (w * l),
      counts = Array.from({ length: maximum }, () => rng(7) + 1),
      total = counts.reduce((a, b) => a + b, 0);
    const expected = new Map<string, number>();
    let any = 0;
    const outcomes = counts.map((n, i) => {
      const words = Array.from({ length: w }, (_, j) =>
        Array.from({ length: l }, (_, k) => (i & (1 << (j * l + k)) ? '1' : '0')).join(''),
      );
      let parity = 0;
      for (let j = 0; j < w; j++) parity ^= (i >>> (j * l)) & ((1 << l) - 1);
      const word = Array.from({ length: l }, (_, k) => (parity & (1 << k) ? '1' : '0')).join('');
      expected.set(word, (expected.get(word) ?? 0) + n);
      if (parity !== 0) any += n;
      return { errorWords: words, probability: { numerator: n, denominator: total } };
    });
    const input: WindowJointParityLawRequest = {
      ...context,
      orderedWindowIds: Array.from({ length: w }, (_, i) => 'w' + i),
      logicalOrder: Array.from({ length: l }, (_, i) => 'L' + i),
      outcomes,
      maxWork: 100000,
    };
    const r = law(input),
      eq = (p: { numerator: string; denominator: string }, n: number) => {
        assert.equal(BigInt(p.numerator) * BigInt(total), BigInt(n) * BigInt(p.denominator));
      };
    for (const x of r.exactTerminalWordLaw) eq(x.probability, expected.get(x.word)!);
    eq(r.exactAnyTerminalLogicalError, any);
    for (let i = 0; i < l; i++)
      eq(
        r.comparison[i]!.exactTerminalError,
        [...expected].reduce((a, [word, n]) => a + (word[i] === '1' ? n : 0), 0),
      );
  }
});
test('reject incomplete mass, duplicate joint words and resource overflow', () => {
  assert.throws(() => law({ ...context, outcomes: [outcome('0', '0', 1, 2)] }), /sum/);
  assert.throws(
    () => law({ ...context, outcomes: [outcome('0', '0', 1, 2), outcome('0', '0', 1, 2)] }),
    /Duplicate/,
  );
  assert.throws(
    () => law({ ...context, outcomes: [outcome('0', '0', 1, 1)], maxWork: 1 }),
    /bounded/,
  );
});
