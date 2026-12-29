import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePauliReadoutContrast as evaluate,
  type PauliReadoutContrastRequest,
} from '../src/research/pauli-readout-factor-contrast.js';
const s = (n: number, d = 1) => ({ numerator: String(n), denominator: String(d) });
const state = {
  spectrumNumerators: [4, 3, 2, 1] as const,
  spectrumDenominator: 10,
  blochNumerators: [0, 0, 2] as const,
  blochDenominator: 10,
  radiusNumerator: 2,
  radiusDenominator: 10,
};
const base: PauliReadoutContrastRequest = {
  contextId: 'factors',
  label: 0,
  baseline: state,
  candidate: { ...state, blochNumerators: [0, 0, -2] },
};
test('identical spectra and readout radius can reverse the label outcome via orientation alone', () => {
  const r = evaluate(base);
  assert.deepEqual(r.totalOutcomeChange, s(-1, 5));
  assert.deepEqual(r.attribution, {
    spectralEnvelope: s(0),
    focusing: s(0),
    orientation: s(-1, 5),
  });
  assert.deepEqual(r.baseline.spectralEnvelope, s(2, 5));
});
test('same spectrum and orientation distinguish concentration into the readout', () => {
  const r = evaluate({
    ...base,
    candidate: { ...state, blochNumerators: [0, 0, 4], radiusNumerator: 4 },
  });
  assert.deepEqual(r.totalOutcomeChange, s(1, 10));
  assert.deepEqual(r.attribution, {
    spectralEnvelope: s(0),
    focusing: s(1, 10),
    orientation: s(0),
  });
});
test('degenerate factors are not assigned artificial unique attribution', () => {
  const r = evaluate({
    ...base,
    baseline: { ...state, blochNumerators: [0, 0, 0], radiusNumerator: 0 },
  });
  assert.equal(r.attribution, null);
  assert.deepEqual(r.totalOutcomeChange, s(-1, 10));
  assert.throws(
    () =>
      evaluate({
        ...base,
        candidate: { ...state, blochNumerators: [0, 0, 5], radiusNumerator: 5 },
      }),
    /spectral envelope/,
  );
  assert.throws(
    () => evaluate({ ...base, candidate: { ...state, radiusNumerator: 3 } }),
    /supplied norm/,
  );
});
