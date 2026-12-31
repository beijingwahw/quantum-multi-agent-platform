import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  optimizeFixedTargetParityTour as plan,
  type FixedTargetParityTourRequest,
} from '../src/research/fixed-target-parity-tour.js';
const r: FixedTargetParityTourRequest = {
  contextId: 'tour',
  pivot: 'p',
  angleUnitId: 'declared-rational-turn',
  controls: [
    { id: 'a', cnotCost: 1 },
    { id: 'b', cnotCost: 1 },
    { id: 'c', cnotCost: 1 },
  ],
  terms: [
    { controls: ['a', 'b'], angleUnits: 5 },
    { controls: ['a', 'c'], angleUnits: 7 },
  ],
  maxStates: 1000,
  maxWork: 10000,
};
test('two cubic phase rotations share one pivot parity and reduce 8 CNOTs to 6', () => {
  const a = plan(r);
  assert.equal(a.minimumCnotCost, '6');
  assert.equal(a.independentComputeUncomputeCost, '8');
  assert.equal(a.cnotCount, 6);
  const b = plan({ ...r, terms: [...r.terms, { controls: ['a', 'b'], angleUnits: -5 }] });
  assert.equal(b.cnotCount, 4);
  assert.equal(b.phaseCount, 1);
});
test('32 independent exhaustive weighted parity-order censuses match optimum', () => {
  for (let trial = 0; trial < 32; trial++) {
    const controls = Array.from({ length: 4 }, (_, i) => ({
        id: String(i),
        cnotCost: 1 + ((trial + i) % 5),
      })),
      masks = Array.from({ length: 15 }, (_, i) => i + 1)
        .filter((v) => (v * 7 + trial * 3) % 9 < 3)
        .slice(0, 6);
    const terms = masks.map((m) => ({
      controls: controls.filter((_c, i) => (m & (1 << i)) !== 0).map((c) => c.id),
      angleUnits: 1,
    }));
    const d = (a: number, b: number) =>
      controls.reduce((s, c, i) => s + (((a ^ b) & (1 << i)) !== 0 ? c.cnotCost : 0), 0);
    let best = Infinity;
    function visit(left: number[], at: number, cost: number) {
      if (left.length === 0) {
        best = Math.min(best, cost + d(at, 0));
        return;
      }
      for (const x of left)
        visit(
          left.filter((y) => y !== x),
          x,
          cost + d(at, x),
        );
    }
    visit(masks, 0, 0);
    const a = plan({ ...r, controls, terms });
    assert.equal(a.minimumCnotCost, String(best));
  }
});
