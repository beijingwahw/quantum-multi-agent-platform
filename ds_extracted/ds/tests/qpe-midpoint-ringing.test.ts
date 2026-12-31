import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateQpeMidpointRinging } from '../src/research/qpe-midpoint-ringing.js';
const near = (a: number, b: number, t = 1e-10) => assert.ok(Math.abs(a - b) < t, `${a} != ${b}`);
test('paper midpoint extremes: large decoded ratio at first half-bin and near-Nyquist false high probability', () => {
  const r = {
    phaseBits: 14,
    midpointIndex: 0,
    groundEnergyUnits: -1,
    maximumEnergyUnits: 1,
    maxBins: 16384,
  };
  const a = evaluateQpeMidpointRinging(r);
  near(a.mass, 1);
  assert.equal(a.largestMagnitudeRatio, 16384);
  assert.equal(a.smallestMagnitudeRatio, 16382);
  assert.ok(a.outsideSpectrum > 0.59);
  assert.ok(a.expectedIndependentAttemptsPerAccepted! > 2.4);
  const b = evaluateQpeMidpointRinging({ ...r, midpointIndex: 8191 });
  near(b.largestEstimateMass, 4 / Math.PI ** 2, 1e-8);
  assert.ok(b.aboveSpectrum > 0.4);
  assert.ok(b.clippedRmsUnits < b.rawRmsUnits);
});
test('same-register sine taper reduces far ringing without guaranteeing spectral-range admission', () => {
  const r = {
    phaseBits: 14,
    midpointIndex: 0,
    groundEnergyUnits: -1,
    maximumEnergyUnits: 1,
    maxBins: 16384,
  };
  const a = evaluateQpeMidpointRinging(r);
  const b = evaluateQpeMidpointRinging({ ...r, window: 'sine' });
  near(b.mass, 1);
  assert.equal(a.largestEstimateUnits, b.largestEstimateUnits);
  assert.ok(b.rawRmsUnits < a.rawRmsUnits / 10);
  assert.ok(b.outsideSpectrum > 0);
  const c = evaluateQpeMidpointRinging({ ...r, window: 'sine', midpointIndex: 8191 });
  assert.ok(c.aboveSpectrum > 0.49); // a taper cannot remove the signed decoding seam
});
test('128 independent full complex DFT references reproduce rectangular and sine mass, RMS and rejection', () => {
  let rng = 71;
  const draw = (n: number) => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return (rng >>> 16) % n;
  };
  for (let sample = 0; sample < 64; sample++) {
    const m = 1 + draw(5),
      n = 2 ** m,
      k = draw(n / 2),
      g = 1 + draw(7),
      max = 1 + draw(12);
    for (const window of ['rectangular', 'sine'] as const) {
      const r = evaluateQpeMidpointRinging({
        phaseBits: m,
        midpointIndex: k,
        groundEnergyUnits: -g,
        maximumEnergyUnits: max,
        maxBins: n,
        window,
      });
      let raw = 0,
        clip = 0,
        inside = 0,
        below = 0,
        above = 0,
        keepLoss = 0;
      for (let x = 0; x < n; x++) {
        let re = 0,
          im = 0;
        for (let j = 0; j < n; j++) {
          const a =
            window === 'rectangular'
              ? 1 / Math.sqrt(n)
              : Math.sqrt(2 / (n + 1)) * Math.sin((Math.PI * (j + 1)) / (n + 1));
          const phase = (-2 * Math.PI * (k + 0.5 + x) * j) / n;
          re += (a * Math.cos(phase)) / Math.sqrt(n);
          im += (a * Math.sin(phase)) / Math.sqrt(n);
        }
        const p = re * re + im * im,
          e = (2 * g * (x <= n / 2 ? x : x - n)) / (2 * k + 1);
        raw += p * (e + g) ** 2;
        clip += p * (Math.max(-g, Math.min(max, e)) + g) ** 2;
        if (e < -g) below += p;
        else if (e > max) above += p;
        else {
          inside += p;
          keepLoss += p * (e + g) ** 2;
        }
      }
      near(r.belowSpectrum, below);
      near(r.aboveSpectrum, above);
      near(r.acceptedMass, inside);
      near(r.rawRmsUnits, Math.sqrt(raw));
      near(r.clippedRmsUnits, Math.sqrt(clip));
      near(r.conditionalAcceptedRmsUnits!, Math.sqrt(keepLoss / inside));
      near(r.expectedIndependentAttemptsPerAccepted!, 1 / inside);
    }
  }
});
test('strict declared energy and work budgets reject malformed stress cases', () => {
  const r = {
    phaseBits: 5,
    midpointIndex: 0,
    groundEnergyUnits: -5,
    maximumEnergyUnits: 4,
    maxBins: 32,
  };
  assert.throws(() => evaluateQpeMidpointRinging({ ...r, maxBins: 31 }), /bin budget/);
  assert.throws(() => evaluateQpeMidpointRinging({ ...r, midpointIndex: 16 }), /Invalid/);
  assert.throws(() => evaluateQpeMidpointRinging({ ...r, groundEnergyUnits: 0 }), /Invalid/);
  assert.throws(
    () => evaluateQpeMidpointRinging({ ...r, maximumEnergyUnits: Infinity }),
    /Invalid/,
  );
});
