import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fitCzTemporalModel,
  planCzTemporalCorrection,
  evaluateCzTemporalHeldout,
} from '../src/research/cz-temporal-context.js';
import type {
  CzTemporalCalibration,
  CzPhaseObservation,
  CzTemporalHeldoutObservation,
} from '../src/research/cz-temporal-context.js';
function observation(
  depth: number,
  angleUnits: readonly [number, number, number],
): CzPhaseObservation {
  return { artifactId: 'depth' + depth, depth, acquiredAtMs: 10 + depth, angleUnits };
}
const cal: CzTemporalCalibration = {
  deviceId: 'test-device',
  calibrationId: 'frozen-1',
  layoutDigest: 'a'.repeat(64),
  pair: ['q0', 'q1'],
  angleDenominator: 1000,
  frozenAtMs: 20,
  origin: 'synthetic',
  model: 'unwrapped-commuting-diagonal-zero-gap-repeated-pair',
  observations: [
    observation(0, [4, 3, 2]),
    observation(1, [12, 1, 6]),
    observation(2, [-1, 10, 9]),
    observation(3, [2, 14, 12]),
  ],
};
test('first/last sum is identifiable, not the individual endpoints; spam counted once', () => {
  const f = fitCzTemporalModel(cal);
  assert.deepEqual(f.spamOnceUnits, ['4', '3', '2']);
  assert.deepEqual(f.isolatedUnits, ['8', '-2', '4']);
  assert.deepEqual(f.firstPlusLastUnits, ['-5', '7', '7']);
  assert.deepEqual(f.interiorUnits, ['3', '4', '3']);
  assert.equal(f.endpointIdentifiability, 'sum-only-equal-split-gauge');
  const p = planCzTemporalCorrection(cal, 4);
  assert.deepEqual(
    p.corrections.map((x) => x.context),
    ['first', 'interior', 'interior', 'last'],
  );
  assert.deepEqual(p.corrections[0]!.localZNumerators, ['5', '-7']);
  assert.deepEqual(p.correctedGatePhaseNumerators, ['0', '0', '26']);
  assert.deepEqual(p.predictedSpamPlusResidualNumerators, ['8', '6', '30']);
  assert.equal(p.phaseUnitsDenominator, '2000');
});
test('all repeated-depth corrections cancel local phases exactly; conditional term remains', () => {
  for (let depth = 0; depth < 100; depth++) {
    const p = planCzTemporalCorrection(cal, depth),
      original = p.uncorrectedGatePhaseNumerators.map(BigInt),
      u = String(original[2]!);
    assert.deepEqual(p.correctedGatePhaseNumerators, ['0', '0', u]);
    assert.equal(p.corrections.length, depth);
    // Independent diagonal basis phases, with exact integer exponents.
    for (const s of [-1n, 1n])
      for (const t of [-1n, 1n]) {
        const before = s * original[0]! + t * original[1]! + s * t * original[2]!;
        const correction = p.corrections.reduce(
          (sum, c) => sum + s * BigInt(c.localZNumerators[0]) + t * BigInt(c.localZNumerators[1]),
          0n,
        );
        assert.equal(before + correction, s * t * original[2]!);
      }
  }
});
test('unseen depth 4 prediction is frozen, isolated baseline can be worse, no fabricated hardware claim', () => {
  const o: CzTemporalHeldoutObservation = {
    ...observation(4, [5, 18, 15]),
    acquiredAtMs: 21,
    deviceId: cal.deviceId,
    calibrationId: cal.calibrationId,
    layoutDigest: cal.layoutDigest,
    pair: cal.pair,
    angleDenominator: cal.angleDenominator,
    model: cal.model,
  };
  const r = evaluateCzTemporalHeldout(cal, o);
  assert.equal(r.contextSquaredErrorNumerator, '0');
  assert.ok(BigInt(r.isolatedSquaredErrorNumerator) > 0n);
  assert.throws(() => evaluateCzTemporalHeldout(cal, { ...o, acquiredAtMs: 20 }), /contaminated/);
  assert.throws(
    () => evaluateCzTemporalHeldout(cal, { ...o, artifactId: 'depth2' }),
    /contaminated/,
  );
  assert.throws(() => evaluateCzTemporalHeldout(cal, { ...o, pair: ['q1', 'q0'] }), /contaminated/);
  assert.throws(
    () => evaluateCzTemporalHeldout(cal, { ...o, calibrationId: 'other' }),
    /contaminated/,
  );
});
test('identity binds timeline and model; rejects duplicate training depths, malformed units', () => {
  const r = fitCzTemporalModel(cal);
  assert.equal(
    r.modelDigest,
    fitCzTemporalModel({ ...cal, observations: [...cal.observations].reverse() }).modelDigest,
  );
  assert.notEqual(r.modelDigest, fitCzTemporalModel({ ...cal, frozenAtMs: 21 }).modelDigest);
  assert.throws(
    () =>
      fitCzTemporalModel({
        ...cal,
        observations: [...cal.observations.slice(0, 3), cal.observations[1]!],
      }),
    /duplicate/,
  );
  assert.throws(
    () =>
      fitCzTemporalModel({
        ...cal,
        observations: [...cal.observations.slice(0, 3), observation(3, [3, NaN, 0])],
      }),
    /Invalid/,
  );
});
