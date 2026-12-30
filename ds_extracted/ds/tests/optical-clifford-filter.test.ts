import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateOpticalCliffordFilter as filter,
  boundOpticalNoiseBandLedger as ledger,
  selectOpticalDriveByModel,
} from '../src/research/optical-clifford-filter.js';
const close = (a: number, b: number, tolerance = 1e-11) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(a), Math.abs(b)), `${a} != ${b}`);
const common = { rabiHz: 5120, idleSeconds: 1.7e-6, intensityProbeShiftHz: 200 };
test('zero-frequency and resonance form factors stay finite and match analytic/fundamental integrals', () => {
  const dc = filter({ ...common, frequencyHz: 0 }),
    Omega = 2 * Math.PI * common.rabiHz;
  close(dc.frequencyForm, 2 / Omega + common.idleSeconds);
  close(dc.intensityForm, 2 / Omega);
  close(dc.sidebandForm, 0);
  close(dc.rectangularForm, 1 / (4 * common.rabiHz));
  close(dc.B, 13 / 18);
  close(dc.C, 4 / 3);
  const at = filter({ ...common, frequencyHz: common.rabiHz });
  for (const f of [common.rabiHz * (1 - 1e-10), common.rabiHz * (1 + 1e-10)]) {
    const nearby = filter({ ...common, frequencyHz: f });
    close(at.frequencyForm, nearby.frequencyForm, 1e-12);
    close(at.sidebandForm, nearby.sidebandForm, 1e-12);
  }
});

test('64 independent Simpson quadratures verify symmetric pulse wings and odd sideband envelope, including removable poles', () => {
  let seed = 9162;
  const random = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 16) % n;
  };
  for (let trial = 0; trial < 64; trial++) {
    const rabiHz = 1000 + random(30000),
      idleSeconds = random(100) * 1e-6;
    const frequencyHz = trial % 8 === 0 ? rabiHz : trial % 8 === 1 ? 0 : random(100000);
    const f = filter({ rabiHz, idleSeconds, frequencyHz }),
      omega = 2 * Math.PI * frequencyHz,
      Omega = 2 * Math.PI * rabiHz;
    const tp = 1 / (4 * rabiHz),
      a = idleSeconds / 2;
    function simpson(fn: (t: number) => number, end: number) {
      const N = 4096,
        h = end / N;
      let sum = fn(0) + fn(end);
      for (let j = 1; j < N; j++) sum += (j % 2 === 0 ? 2 : 4) * fn(j * h);
      return (h * sum) / 3;
    }
    const wing = 2 * simpson((u) => Math.cos(Omega * u) * Math.cos(omega * (a + u)), tp);
    const side = 2 * simpson((u) => Math.sin(Omega * u) * Math.sin(omega * (a + u)), tp);
    const plateau = 2 * simpson((u) => Math.cos(omega * u), a);
    close(f.intensityForm, wing, 2e-12);
    close(f.frequencyForm, wing + plateau, 2e-12);
    close(f.sidebandForm, side, 2e-12);
    if (Math.abs(omega - Omega) > 1 && omega !== 0) {
      const formula =
        (2 / (Omega ** 2 - omega ** 2)) *
        (Omega * Math.cos(omega * (tp + a)) + (Omega ** 2 / omega) * Math.sin(omega * a));
      close(f.frequencyForm, formula, 1e-12);
    }
  }
});

test('finite stationary structure corrections satisfy analytic convergence envelope; Rabi similarity without idle', () => {
  for (const pulseCount of [1, 2, 3, 5, 10, 100, 1000])
    for (const frequencyHz of [0, 5120, 12345, 99500]) {
      const f = filter({ ...common, frequencyHz, pulseCount });
      assert.ok(Math.abs(f.B - f.asymB) <= f.finiteBDeviationUpper + 1e-12);
      assert.ok(f.B >= 0 && f.C >= 0);
      if (pulseCount === 1) {
        assert.equal(f.B, 1);
        assert.equal(f.C, 1);
      }
    }
  const a = filter({ rabiHz: 5000, idleSeconds: 0, frequencyHz: 9382 });
  const b = filter({ rabiHz: 15000, idleSeconds: 0, frequencyHz: 3 * 9382 });
  close(a.frequencyNoiseWeight, 9 * b.frequencyNoiseWeight, 1e-14);
});

test('unknown within-bin PSD mass is enclosed for arbitrary spectral lines and exact point masses', () => {
  const model = ledger({
    ...common,
    bands: [
      { lowerHz: 100, upperHz: 150, frequencyNoiseMass: 3, relativeIntensityMass: 1e-6 },
      { lowerHz: 5110, upperHz: 5130, frequencyNoiseMass: 2, relativeIntensityMass: 2e-6 },
      { lowerHz: 17000, upperHz: 17000, frequencyNoiseMass: 5, relativeIntensityMass: 3e-6 },
    ],
    trapFrequencyHz: 155000,
    lambDickeEta: 0.1,
  });
  for (const band of model.bands)
    for (let t = 0; t <= 100; t++) {
      const f = filter({
        ...common,
        frequencyHz: band.lowerHz + ((band.upperHz - band.lowerHz) * t) / 100,
      });
      const fn = f.frequencyNoiseWeight * band.frequencyNoiseMass,
        rin = f.relativeIntensityNoiseWeight * band.relativeIntensityMass;
      assert.ok(fn >= band.frequencyNoise.lower - 1e-14 && fn <= band.frequencyNoise.upper + 1e-14);
      assert.ok(
        rin >= band.relativeIntensityNoise.lower - 1e-14 &&
          rin <= band.relativeIntensityNoise.upper + 1e-14,
      );
    }
  const line = model.bands[2]!;
  close(line.frequencyNoise.lower, line.frequencyNoise.upper);
  close(line.relativeIntensityNoise.lower, line.relativeIntensityNoise.upper);
  assert.equal(model.scope, 'first-order-stationary-model-not-device-fidelity-bound');
  assert.ok(model.modeledErrorLower <= model.modeledErrorUpper);
  assert.ok(model.sidebandModelError >= 0);
});

test('invalid spectral dimensions, overlaps and missing sideband parameters fail closed', () => {
  assert.throws(() => filter({ ...common, rabiHz: 0, frequencyHz: 10 }), /Invalid/);
  assert.throws(() => filter({ ...common, frequencyHz: 10, pulseCount: 0 }), /Invalid/);
  const band = { lowerHz: 100, upperHz: 200, frequencyNoiseMass: 1, relativeIntensityMass: 1e-6 };
  assert.throws(
    () => ledger({ ...common, bands: [band, { ...band, lowerHz: 199 }] }),
    /ordered disjoint/,
  );
  assert.throws(
    () => ledger({ ...common, bands: [band], trapFrequencyHz: 150000 }),
    /supplied together/,
  );
});

test('conditional drive selection respects duration and reports overlapping model intervals', () => {
  const base = {
    intensityProbeShiftHz: 0,
    bands: [{ lowerHz: 0, upperHz: 0, frequencyNoiseMass: 1, relativeIntensityMass: 0 }],
    candidates: [
      {
        id: 'slow',
        rabiHz: 1000,
        idleSeconds: 0,
        additionalErrorLower: 0,
        additionalErrorUpper: 0,
      },
      {
        id: 'fast',
        rabiHz: 10000,
        idleSeconds: 0,
        additionalErrorLower: 0,
        additionalErrorUpper: 0,
      },
      {
        id: 'faster-with-other-error',
        rabiHz: 20000,
        idleSeconds: 0,
        additionalErrorLower: 1e-5,
        additionalErrorUpper: 2e-5,
      },
    ],
    maxBlockSeconds: 1e-4,
  };
  const result = selectOpticalDriveByModel(base);
  assert.equal(result.selectedId, 'fast');
  assert.equal(result.candidates[0]!.admitted, false);
  assert.equal(result.strictlySeparatedInModel, true);
  assert.equal(selectOpticalDriveByModel({ ...base, maxBlockSeconds: 1e-6 }).selectedId, null);
  const uncertain = selectOpticalDriveByModel({
    ...base,
    candidates: base.candidates.map((c) => ({
      ...c,
      additionalErrorLower: 0,
      additionalErrorUpper: 1e-3,
    })),
  });
  assert.equal(uncertain.strictlySeparatedInModel, false);
});
