import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  certifyExactRbStaticDetuningFilter,
  type ExactRbStaticDetuningFilterRequest,
  type RbSquareQuarterTurn,
} from '../src/research/exact-rb-static-detuning-filter.js';
import { verifyExactRbStaticDetuningFilter } from '../src/research/exact-rb-static-detuning-filter-replay.js';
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
test('two nonopposite physical axes yield exact static cancellation despite more pulses', () => {
  for (const alphabet of [
    ['x+', 'y+'],
    ['x+', 'y-'],
  ] as const) {
    const r = library(alphabet),
      p = certifyExactRbStaticDetuningFilter(r);
    assert.ok(p.certificate);
    assert.equal(p.certificate.leadingStaticDetuningCanceled, true);
    assert.deepEqual(p.certificate.asymptoticScaledStaticFilter, {
      numerator: '0',
      denominator: '1',
    });
    assert.ok(BigInt(p.certificate.singleCliffordScaledFilter.numerator) > 0n);
    assert.equal(
      verifyExactRbStaticDetuningFilter(r, p).status,
      'verified-exact-RB-static-detuning-filter',
    );
  }
  const r = library(['x+', 'x-', 'y+', 'y-']),
    p = certifyExactRbStaticDetuningFilter(r);
  assert.ok(p.certificate);
  assert.equal(p.certificate.leadingStaticDetuningCanceled, false);
  assert.ok(BigInt(p.certificate.asymptoticScaledStaticFilter.numerator) > 0n);
  assert.equal(
    verifyExactRbStaticDetuningFilter(r, p).status,
    'verified-exact-RB-static-detuning-filter',
  );
  const bad = structuredClone(p);
  bad.certificate.leadingStaticDetuningCanceled = true;
  assert.equal(verifyExactRbStaticDetuningFilter(r, bad).status, 'proof-mismatch');
  const dup = {
    ...r,
    cliffords: r.cliffords.map((c, i) => (i === 1 ? { ...c, pulses: r.cliffords[0]!.pulses } : c)),
  };
  assert.throws(() => certifyExactRbStaticDetuningFilter(dup), /endpoints duplicate/);
});
test('explicit instantaneous virtual-Z operations have a separately verified declared model', () => {
  const r = library(['x+', 'vz+', 'vz-']),
    p = certifyExactRbStaticDetuningFilter(r);
  assert.ok(p.certificate);
  assert.ok(p.certificate.totalVirtualQuarterTurns > 0);
  assert.equal(
    verifyExactRbStaticDetuningFilter(r, p).status,
    'verified-exact-RB-static-detuning-filter',
  );
  assert.equal(certifyExactRbStaticDetuningFilter({ ...r, maximumWork: 1 }).certificate, null);
});
