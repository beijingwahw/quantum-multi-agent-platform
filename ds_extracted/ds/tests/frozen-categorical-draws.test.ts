import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createBoundedDecoderDraws,
  DecoderDrawBudget,
  drawFrozenCategorical,
  prepareFrozenCategoricalGroups,
} from '../src/research/frozen-categorical-draws.js';

test('shared categorical integer preparation preserves exact support and deterministic two-stream budgets', () => {
  const groups = prepareFrozenCategoricalGroups({
    maxRationalBits: 128,
    groups: [
      {
        outcomes: [
          { id: 'Z', syndrome: '', probability: { numerator: '1', denominator: '3' } },
          { id: 'A', syndrome: '', probability: { numerator: '0', denominator: '1' } },
          { id: 'B', syndrome: '', probability: { numerator: '2', denominator: '3' } },
        ],
      },
    ],
  });
  const group = groups[0]!;
  assert.equal(group.den, 3n);
  assert.deepEqual(group.weights, [0n, 2n, 1n]);
  assert.equal(drawFrozenCategorical(group, () => 0n).id, 'B');
  assert.equal(drawFrozenCategorical(group, () => 1n).id, 'B');
  assert.equal(drawFrozenCategorical(group, () => 2n).id, 'Z');
  const draws = createBoundedDecoderDraws(42, 177, 64);
  const other = createBoundedDecoderDraws(42, 177, 64);
  assert.equal(draws.drawFault(1n), 0n);
  assert.equal(draws.words, 0);
  for (let i = 0; i < 8; i++) {
    assert.equal(draws.drawMarker(256n), other.drawMarker(256n));
    assert.equal(draws.drawFault(3n), other.drawFault(3n));
  }
  assert.equal(draws.words, other.words);
  assert.equal(draws.rejections, other.rejections);
  const limited = createBoundedDecoderDraws(42, 177, 1);
  assert.throws(() => limited.drawFault(1n << 33n), DecoderDrawBudget);
  assert.equal(limited.words, 0);
});
