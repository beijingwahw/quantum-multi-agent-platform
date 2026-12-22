import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupInteractionAngles, expandGroupedAngles } from '../src/core/k-interaction-angle.js';
describe('k-interaction-angle QAOA', () => {
  it('shares angles by interaction order and expands exactly', () => {
    const terms = [
      { order: 2, coefficient: 1 },
      { order: 3, coefficient: 2 },
      { order: 2, coefficient: -1 },
    ];
    const grouped = groupInteractionAngles(
      terms,
      new Map([
        [2, 0.2],
        [3, 0.4],
      ]),
    );
    assert.deepEqual(grouped.orders, [2, 3]);
    assert.deepEqual(grouped.angles, [0.2, 0.4]);
    assert.deepEqual(expandGroupedAngles(grouped, terms), [0.2, 0.4, 0.2]);
  });
});
