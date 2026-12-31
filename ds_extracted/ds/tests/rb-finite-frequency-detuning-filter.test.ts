import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type ExactRbStaticDetuningFilterRequest,
  type RbSquareQuarterTurn,
} from '../src/research/exact-rb-static-detuning-filter.js';
import { evaluateRbFiniteFrequencyDetuningFilter } from '../src/research/rb-finite-frequency-detuning-filter.js';
import { verifyRbFiniteFrequencyDetuningFilter } from '../src/research/rb-finite-frequency-detuning-filter-replay.js';
function library(alphabet: readonly RbSquareQuarterTurn[]): ExactRbStaticDetuningFilterRequest {
  const states: Array<{ axes: [number, number, number]; pulses: RbSquareQuarterTurn[] }> = [
      { axes: [1, 2, 3], pulses: [] },
    ],
    seen = new Set(['1,2,3']);
  for (const {
    axes: [x, y, z],
    pulses,
  } of states) {
    for (const g of alphabet) {
      let v: [number, number, number];
      switch (g) {
        case 'x+':
          v = [x, -z, y];
          break;
        case 'x-':
          v = [x, z, -y];
          break;
        case 'y+':
          v = [z, y, -x];
          break;
        case 'y-':
          v = [-z, y, x];
          break;
        case 'vz+':
          v = [-y, x, z];
          break;
        case 'vz-':
          v = [y, -x, z];
          break;
      }
      if (!seen.has(v.join(','))) {
        seen.add(v.join(','));
        states.push({ axes: v, pulses: [...pulses, g] });
      }
    }
  }
  assert.equal(states.length, 24);
  return {
    maximumWork: 100000,
    cliffords: states.map((x, i) => ({ id: 'c' + i, pulses: x.pulses })),
  };
}

test('unequal-duration protected Clifford model has zero static asymptote but finite sequence boundary contribution', () => {
  const r = {
    compilation: library(['x+', 'y+']),
    frequencyTimesPulseDuration: [0, 0.05, 0.5, 1, 3],
    randomCliffordCount: 32,
    maximumSeriesTerms: 256,
    maximumWork: 10000000,
    maximumIndependentReplayWork: 100000000,
    replayAbsoluteTolerance: 0.00001,
  };
  const p = evaluateRbFiniteFrequencyDetuningFilter(r);
  assert.ok(p.certificate);
  const zero = p.certificate.rows[0]!;
  assert.ok(zero.asymptotic);
  assert.ok(Math.abs(zero.asymptotic.normalizedFilter) < 1e-12);
  assert.ok(zero.normalizedFiniteSequenceFilterPerClifford > 0);
  assert.ok(p.certificate.rows[2]!.normalizedFiniteSequenceFilterPerClifford > 0);
  const q = verifyRbFiniteFrequencyDetuningFilter(r, p);
  assert.equal(q.status, 'independently-reproduced-declared-RB-finite-frequency-filter');
  assert.ok(q.certificate.maximumObservedDisagreement < r.replayAbsoluteTolerance);
  const bad = structuredClone(p);
  bad.certificate.rows[0]!.rawNormalizedFiniteSequenceFilterPerClifford = 1;
  assert.equal(verifyRbFiniteFrequencyDetuningFilter(r, bad).status, 'proof-mismatch');
});
test('static unprotected result agrees with exact rational static scale and independent numerical replay', () => {
  const r = {
    compilation: library(['x+', 'x-', 'y+', 'y-']),
    frequencyTimesPulseDuration: [0, 0.2, 0.5],
    randomCliffordCount: 16,
    maximumSeriesTerms: 128,
    maximumWork: 10000000,
    maximumIndependentReplayWork: 100000000,
    replayAbsoluteTolerance: 0.00001,
  };
  const p = evaluateRbFiniteFrequencyDetuningFilter(r);
  assert.ok(p.certificate);
  const exact = p.certificate.staticReplay.certificate.asymptoticScaledStaticFilter;
  const a = (Number(exact.numerator) / Number(exact.denominator)) * (2 / Math.PI) ** 2;
  assert.ok(Math.abs(p.certificate.rows[0]!.asymptotic!.normalizedFilter - a) < 1e-12);
  assert.ok(a > 0);
  assert.equal(
    verifyRbFiniteFrequencyDetuningFilter(r, p).status,
    'independently-reproduced-declared-RB-finite-frequency-filter',
  );
});
