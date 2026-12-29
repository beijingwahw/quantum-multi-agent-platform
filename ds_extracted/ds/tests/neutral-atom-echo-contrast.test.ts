import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateNeutralAtomEchoContrast as evalEcho,
  type NeutralAtomEchoContrastRequest,
} from '../src/research/neutral-atom-echo-contrast.js';
function rows(id: string, counts: number[], shots = 1000000, lost = 0) {
  return counts.map((returned, i) => ({
    phaseQuarterTurns: i as 0 | 1 | 2 | 3,
    seriesId: id + i,
    shots,
    returned,
    lost,
  }));
}
const r: NeutralAtomEchoContrastRequest = {
  contextId: 'matched',
  deviceId: 'synthetic',
  echoSequenceDigest: 'echo',
  motionPlanDigest: 'move',
  echoTimeTicks: 100,
  tickUnit: 'tick',
  calibrationEpoch: 'epoch',
  evidenceOrigin: 'synthetic',
  assumption: 'declared-iid-within-phase-series',
  confidenceFailureNumerator: 1,
  confidenceFailureDenominator: 20,
  minimumRetentionRatioNumerator: 9,
  minimumRetentionRatioDenominator: 10,
  moving: rows('m', [880000, 500000, 120000, 500000]),
  static: rows('s', [900000, 500000, 100000, 500000]),
};
test('matched four-phase return contrast satisfies a conservative declared ratio, with loss separately retained', () => {
  const a = evalEcho(r);
  assert.equal(a.admitted, true);
  assert.ok(a.ratio);
  assert.ok(Number(a.ratio.lower.numerator) / 1e9 < 0.95);
  assert.ok(Number(a.ratio.upper.numerator) / 1e9 > 0.95);
  assert.equal(a.intrinsicCoherenceOrHardwareAdvantageProved, false);
  const loss = evalEcho({
    ...r,
    moving: rows('m', [700000, 400000, 100000, 400000], 1000000, 200000),
  });
  assert.equal(loss.admitted, false);
  assert.equal(loss.moving.phases[0]?.lost, 200000);
});
test('unidentified static contrast and reused phase evidence fail closed', () => {
  const a = evalEcho({ ...r, static: rows('s', [500000, 500000, 500000, 500000]) });
  assert.equal(a.ratio, null);
  assert.equal(a.admitted, false);
  assert.throws(() => evalEcho({ ...r, static: r.moving }), /duplicate/);
  assert.throws(
    () => evalEcho({ ...r, moving: rows('m', [900000, 500000, 100000, 500000], 1000000, 200000) }),
    /counts/,
  );
});
