import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundSingleToneEnergyGap,
  type ComplexShotSample,
  type SingleToneTimePair,
} from '../src/research/single-tone-gap.js';
const contextId = 'ideal-single-tone';
function sample(
  id: string,
  time: number,
  phase: number,
  amplitude: number,
  shots = 1000000,
): ComplexShotSample {
  const coord = (quadrature: 'real' | 'imaginary', mean: number) => {
    const plus = Math.round(((mean + 1) * shots) / 2);
    return {
      contextId,
      seriesId: id,
      quadrature,
      time,
      executionId: id + String(time) + quadrature,
      plus,
      minus: shots - plus,
    };
  };
  return {
    real: coord('real', amplitude * Math.cos(phase)),
    imaginary: coord('imaginary', amplitude * Math.sin(phase)),
  };
}
function pair(
  id: string,
  phase: number,
  increment: number,
  amplitude = 0.8,
  shots = 1000000,
): SingleToneTimePair {
  return {
    seriesId: id,
    zero: sample(id, 0, phase, amplitude, shots),
    later: sample(id, 2, phase + increment, amplitude, shots),
  };
}
const common = {
  contextId,
  confidence: 0.95,
  timeStep: 2,
  assumeSingleToneAndNyquistGap: true as const,
};
test('retains direct phase increment despite complex initial phase', () => {
  const r = boundSingleToneEnergyGap({ ...common, mode: 'direct', direct: pair('d', 2.7, 1.2) });
  assert.equal(r.status, 'bounded');
  assert.equal(r.shots, '4000000');
  assert.ok(r.gapInterval![0] < 0.6 && r.gapInterval![1] > 0.6);
  assert.ok(r.gapInterval![1] - r.gapInterval![0] < 0.03);
});
test('indirect frequencies on opposite sides of alias branch retain the small signed gap', () => {
  const r = boundSingleToneEnergyGap({
    ...common,
    mode: 'independent',
    first: pair('h', 0.4, 3.2),
    second: pair('f', -0.7, 2.9),
  });
  assert.equal(r.status, 'bounded');
  assert.equal(r.shots, '8000000');
  assert.ok(r.gapInterval![0] < 0.15 && r.gapInterval![1] > 0.15);
});
test('rejects unresolved amplitude, alias cut, inconsistent magnitudes, reused execution and cross-context shots', () => {
  assert.equal(
    boundSingleToneEnergyGap({ ...common, mode: 'direct', direct: pair('d', 0, 0.5, 0) }).status,
    'amplitude-unresolved',
  );
  assert.equal(
    boundSingleToneEnergyGap({ ...common, mode: 'direct', direct: pair('d', 0, Math.PI) }).status,
    'alias-boundary',
  );
  const direct = pair('d', 0, 0);
  const impossible = {
    ...direct,
    zero: {
      real: { ...direct.zero.real, plus: 1000000, minus: 0 },
      imaginary: { ...direct.zero.imaginary, plus: 1000000, minus: 0 },
    },
  };
  assert.equal(
    boundSingleToneEnergyGap({ ...common, mode: 'direct', direct: impossible }).status,
    'inconsistent-evidence',
  );
  assert.throws(
    () =>
      boundSingleToneEnergyGap({
        ...common,
        mode: 'direct',
        direct: { ...direct, later: direct.zero },
      }),
    /reused/,
  );
  assert.throws(
    () =>
      boundSingleToneEnergyGap({
        ...common,
        mode: 'direct',
        direct: {
          ...direct,
          later: { ...direct.later, real: { ...direct.later.real, contextId: 'stale' } },
        },
      }),
    /counts/,
  );
});

test('rejects time, quadrature and amplitude inconsistency and weak assumptions', () => {
  const direct = pair('d', 0, 0.5);
  assert.equal(
    boundSingleToneEnergyGap({
      ...common,
      mode: 'direct',
      direct: { ...direct, later: sample('d', 2, 0.5, 0.3) },
    }).status,
    'inconsistent-evidence',
  );
  assert.throws(
    () =>
      boundSingleToneEnergyGap({
        ...common,
        mode: 'direct',
        assumeSingleToneAndNyquistGap: false,
        direct,
      }),
    /assumptions/,
  );
  assert.throws(
    () =>
      boundSingleToneEnergyGap({
        ...common,
        mode: 'direct',
        direct: {
          ...direct,
          later: { ...direct.later, real: { ...direct.later.real, quadrature: 'imaginary' } },
        },
      }),
    /counts/,
  );
  assert.throws(
    () =>
      boundSingleToneEnergyGap({ ...common, mode: 'independent', first: direct, second: direct }),
    /duplicate/,
  );
});
