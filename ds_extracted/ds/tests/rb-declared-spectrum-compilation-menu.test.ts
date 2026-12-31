import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  type ExactRbStaticDetuningFilterRequest,
  type RbSquareQuarterTurn,
} from '../src/research/exact-rb-static-detuning-filter.js';
import {
  selectRbDeclaredSpectrumCompilationMenu,
  type RbDeclaredSpectrumCompilationMenuRequest,
} from '../src/research/rb-declared-spectrum-compilation-menu.js';
import { verifyRbDeclaredSpectrumCompilationMenu } from '../src/research/rb-declared-spectrum-compilation-menu-replay.js';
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

test('declared pure low-frequency spectrum selects verified protected angle family only if not numerically tied', () => {
  const f = (numerator: number, denominator = 1) => ({ numerator, denominator });
  const r: RbDeclaredSpectrumCompilationMenuRequest = {
    candidates: [
      { id: 'xy', compilation: library(['x+', 'y+']) },
      { id: 'all', compilation: library(['x+', 'x-', 'y+', 'y-']) },
    ],
    common: {
      randomCliffordCount: 32,
      maximumSeriesTerms: 128,
      maximumWork: 10000000,
      maximumIndependentReplayWork: 100000000,
      replayAbsoluteTolerance: 0.00001,
    },
    discreteSpectrum: [{ frequencyTimesPulseDuration: 0, weight: 1 }],
    maximumMeanPhysicalPulses: f(10),
    maximumScaledStaticFilter: f(100),
    maxRationalBits: 512,
  };
  const p = selectRbDeclaredSpectrumCompilationMenu(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.selectedId, 'xy');
  assert.equal(
    verifyRbDeclaredSpectrumCompilationMenu(r, p).status,
    'independently-reproduced-declared-RB-spectrum-compilation-menu',
  );
  const tied = {
      ...r,
      candidates: [...r.candidates, { id: 'xy2', compilation: r.candidates[0]!.compilation }],
    },
    q = selectRbDeclaredSpectrumCompilationMenu(tied);
  assert.equal(q.certificate?.selectedId, null);
  assert.deepEqual(q.certificate?.nearBestCandidateIds, ['xy', 'xy2']);
  const cap = { ...r, maximumScaledStaticFilter: f(0) },
    a = selectRbDeclaredSpectrumCompilationMenu(cap);
  assert.equal(a.certificate?.rows.find((x) => x.id === 'all')?.eligible, false);
  assert.equal(a.certificate?.selectedId, 'xy');
});
