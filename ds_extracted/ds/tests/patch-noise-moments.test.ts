import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boundPatchNoiseMoments } from '../src/research/patch-noise-moments.js';
test('exact integer Walsh counts invert overlapping independent mechanisms with simultaneous positive log bounds', () => {
  const counts = [0, 0, 0, 0],
    probabilities = [1, 1, 1],
    denominators = [10, 5, 20],
    mask = [1, 2, 3];
  for (let b = 0; b < 8; b++) {
    let mass = 1,
      word = 0;
    for (let j = 0; j < 3; j++) {
      const bit = b & (1 << j);
      mass *= bit ? probabilities[j]! : denominators[j]! - probabilities[j]!;
      if (bit) word ^= mask[j]!;
    }
    counts[word]! += mass * 10000;
  }
  const result = boundPatchNoiseMoments({
    contextId: 'dem',
    patchId: 'two',
    detectors: ['a', 'b'],
    counts: counts.map((count, i) => ({ count, word: String(i & 1) + String(i >> 1) })),
    confidence: 0.95,
  });
  assert.equal(result.status, 'bounded');
  assert.equal(result.totalShots, '10000000');
  for (let i = 0; i < 3; i++) {
    const [lo, hi] = result.effectiveMechanisms![i]!.probabilityInterval,
      truth = [0.1, 0.2, 0.05][i]!;
    assert.ok(lo < truth && hi > truth);
    assert.ok(hi - lo < 0.01);
  }
});
test('nonpositive empirical moments distinguish unresolved from inconsistent assumptions', () => {
  const common = { contextId: 'dem', patchId: 'one', detectors: ['a'], confidence: 0.95 };
  assert.equal(
    boundPatchNoiseMoments({
      ...common,
      counts: [
        { word: '0', count: 1000000 },
        { word: '1', count: 1000000 },
      ],
    }).status,
    'unresolved-moment',
  );
  assert.equal(
    boundPatchNoiseMoments({ ...common, counts: [{ word: '1', count: 1000000 }] }).status,
    'inconsistent-evidence',
  );
  assert.equal(
    boundPatchNoiseMoments({ ...common, counts: [{ word: '0', count: 1 }] }).status,
    'unresolved-moment',
  );
  const low = boundPatchNoiseMoments({ ...common, counts: [{ word: '0', count: 1000000 }] });
  assert.equal(low.status, 'bounded');
  assert.equal(low.effectiveMechanisms![0]!.probabilityInterval[0], 0);
  assert.throws(
    () =>
      boundPatchNoiseMoments({
        ...common,
        counts: [
          { word: '0', count: 1 },
          { word: '0', count: 1 },
        ],
      }),
    /duplicate/,
  );
});
