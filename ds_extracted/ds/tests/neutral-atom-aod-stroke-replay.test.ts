import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  verifyNeutralAtomAodStroke,
  type NeutralAtomAodStrokeRequest,
} from '../src/research/neutral-atom-aod-stroke.js';
import {
  evaluateNeutralAtomAodStrokeIndependently,
  verifyNeutralAtomAodStrokeEvidence,
} from '../src/research/neutral-atom-aod-stroke-replay.js';
test('128 seeded exact planar strokes independently replay continuous minimum, closest witness, and AOD order', () => {
  let seed = 23811;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed % 13) - 6;
  };
  for (let k = 0; k < 128; k++) {
    const r: NeutralAtomAodStrokeRequest = {
      contextId: String(k),
      coordinateUnit: 'grid',
      tickUnit: 'tick',
      minimumSeparation: 2,
      maximumSpeedUnitsPerTick: 3,
      startTick: 1,
      endTick: 4,
      atoms: Array.from({ length: 4 }, (_, i) => ({
        id: String(i),
        from: [rand(), rand()],
        to: [rand(), rand()],
        carriedByAod: true,
      })),
    };
    const e = verifyNeutralAtomAodStroke(r);
    assert.deepEqual(evaluateNeutralAtomAodStrokeIndependently(r), e);
    assert.equal(verifyNeutralAtomAodStrokeEvidence(r, e).valid, true);
    assert.equal(
      verifyNeutralAtomAodStrokeEvidence(r, { ...e, rowViolations: e.rowViolations + 1 }).valid,
      false,
    );
  }
});
